"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import {
  SESSION_TOUCH_INTERVAL_MS,
  SESSION_STORAGE_KEY,
  SESSION_LOGOUT_EVENT_KEY,
  idleSessionId,
  isSessionIdleExpired,
} from "@/lib/session-idle";
import { touchSession } from "@/app/actions/session-actions";

export default function IdleSessionWatcher({ idleTimeoutMinutes }: { idleTimeoutMinutes: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createClient();
  const path = useRef(pathname);
  const reconcile = useRef<() => void>(() => {});

  useEffect(() => {
    let disposed = false;
    let generation = 0;
    let current: string | null = null;
    let stop: (() => void) | undefined;
    async function localId() {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      return idleSessionId(data.session);
    }

    function redirect() {
      if (disposed) return;
      const currentPath = path.current;
      const locale = currentPath.match(/^\/(en|id)(?=\/)/)?.[0] ?? "";
      const dashboard = /^\/(admin|mentor|siswa|profile)(?:\/|$)/.test(currentPath.slice(locale.length));
      const login = dashboard ? "/login" : `${locale}/pembeli/login`;
      router.push(`${login}?reason=idle&next=${encodeURIComponent(currentPath)}`);
      router.refresh();
    }

    async function sync() {
      const attempt = ++generation;
      const id = await localId();
      if (disposed || attempt !== generation || id === current) return;
      stop?.();
      current = null;
      if (!id) return;
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user || await localId() !== id || disposed || attempt !== generation) return;
      current = id;
      stop = watchSession(id, idleTimeoutMinutes, localId, async () => {
        await supabase.auth.signOut({ scope: "local" });
      }, redirect);
    }
    reconcile.current = () => { void sync().catch(() => { /* Retry on the next auth event or navigation. */ }); };
    // Never await another Auth call inside the SDK's auth-state lock.
    const { data: listener } = supabase.auth.onAuthStateChange(() => queueMicrotask(reconcile.current));
    reconcile.current();
    return () => {
      disposed = true;
      stop?.();
      listener.subscription.unsubscribe();
    };
  }, [supabase, router, idleTimeoutMinutes]);

  useEffect(() => {
    if (path.current === pathname) return;
    path.current = pathname;
    // Server Action logins change cookies without emitting a browser SIGNED_IN.
    reconcile.current();
  }, [pathname]);
  return null;
}

// A separate closure per verified session keeps timers and in-flight results isolated.
function watchSession(id: string, minutes: number, localId: () => Promise<string | null>, signOut: () => Promise<void>, redirect: () => void) {
  let active = true;
  let lastCheck = Date.now();
  let lastTouch = lastCheck;
  let lastEvent = 0;
  let pending: Promise<boolean> | undefined;
  let queued = false;
  let retryAfter = 0;
  let trailing: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  const storage = window.localStorage;
  const activityKey = `${SESSION_STORAGE_KEY}:${id}`;
  const logoutKey = `${SESSION_LOGOUT_EVENT_KEY}:${id}`;
  const lastActivity = () => Math.max(lastEvent, Number(storage.getItem(activityKey)) || 0);

  async function logout(remote = false) {
    const latest = await localId();
    if (!active || (latest && latest !== id)) return;
    active = false;
    if (!remote) {
      storage.removeItem(activityKey);
      storage.setItem(logoutKey, String(Date.now()));
      if (latest) await signOut();
    }
    const after = await localId();
    if (!after || after === id) redirect();
  }

  // A Server Action POST would itself refresh the activity cookie in Proxy.
  function checkPolicy() {
    if (Date.now() < retryAfter) return Promise.resolve(false);
    return pending ??= fetch("/api/session/policy", { cache: "no-store", redirect: "error", signal: controller.signal })
      .then(async response => {
        if (!active) return false;
        if (response.status === 401) await logout();
        if (!response.ok || !active) return false;
        const policy = await response.json();
        if (await localId() !== id || !active) return false;
        minutes = policy.idleTimeoutMinutes;
        lastCheck = Date.now();
        if (isSessionIdleExpired(lastActivity(), lastCheck, minutes)) await logout();
        return active;
      })
      .catch(() => false)
      .then(ok => {
        if (!ok) retryAfter = Date.now() + 10_000;
        return ok;
      })
      .finally(() => { pending = undefined; });
  }

  function flushActivity() {
    clearTimeout(trailing);
    if (!active || lastEvent <= lastTouch || Date.now() - lastEvent > 10_000) return;
    if (lastEvent > Number(storage.getItem(activityKey))) storage.setItem(activityKey, String(lastEvent));
    lastTouch = lastEvent;
    localId().then(async latest => {
      if (!active || latest !== id) return;
      const result = await touchSession(id);
      if (!active) return;
      if (result.expired) return logout();
      if (result.idleTimeoutMinutes) {
        minutes = result.idleTimeoutMinutes;
        lastCheck = Date.now();
      }
    }).catch(() => { /* Proxy checks the cookie again on the next request. */ });
  }

  async function onEvent() {
    if (!active || queued) return;
    if (pending || isSessionIdleExpired(lastActivity(), Date.now(), 15)) {
      queued = true;
      const ok = await checkPolicy();
      queued = false;
      if (!ok || !active) return;
    }
    const now = Date.now();
    if (now - Number(storage.getItem(activityKey)) >= 5000) storage.setItem(activityKey, String(now));
    lastEvent = now;
    clearTimeout(trailing);
    if (now - lastTouch >= SESSION_TOUCH_INTERVAL_MS) flushActivity();
    else trailing = setTimeout(flushActivity, 2000);
  }

  if (!storage.getItem(activityKey)) storage.setItem(activityKey, String(lastCheck));
  else if (isSessionIdleExpired(lastActivity(), lastCheck, 15)) void checkPolicy();

  function onStorage(event: StorageEvent) {
    if (event.key === logoutKey && event.newValue && active) void logout(true).catch(() => {});
  }
  function onVisibilityChange() {
    if (!active) return;
    if (document.visibilityState === "visible") void checkPolicy();
    else flushActivity();
  }
  const interval = setInterval(() => {
    if (!active) return;
    const now = Date.now();
    if (now - lastCheck >= SESSION_TOUCH_INTERVAL_MS || isSessionIdleExpired(lastActivity(), now, minutes)) {
      void checkPolicy();
    }
  }, 60_000);
  const events = ["mousemove", "keydown", "click", "scroll", "touchstart"];
  events.forEach(evt => window.addEventListener(evt, onEvent, { passive: true }));
  window.addEventListener("storage", onStorage);
  document.addEventListener("play", onEvent, true);
  document.addEventListener("timeupdate", onEvent, true);
  document.addEventListener("visibilitychange", onVisibilityChange);

  return () => {
    active = false;
    controller.abort();
    clearTimeout(trailing);
    clearInterval(interval);
    events.forEach(evt => window.removeEventListener(evt, onEvent));
    window.removeEventListener("storage", onStorage);
    document.removeEventListener("play", onEvent, true);
    document.removeEventListener("timeupdate", onEvent, true);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
