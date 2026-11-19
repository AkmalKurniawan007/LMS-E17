"use client"

import React, { useState, useEffect, useRef } from "react"
import Link from "next/link"
import { createClient } from "@/utils/supabase/client"
import {
  MessageCircle,
  ArrowLeft,
  RefreshCw,
  Lock,
  Users,
  User,
  Clock,
  AlertCircle,
  MessageSquare,
} from "lucide-react"
import MarketingHeader from "@/components/marketing/MarketingHeader"
import FooterSection from "@/components/marketing/sections/FooterSection"
import { getChatRooms, getRoomMessages, type ChatRoom, type ChatMessage } from "./actions"

interface ChatHistoryClientProps {
  locale?: string
}

export default function ChatHistoryClient({
  locale = "id",
}: ChatHistoryClientProps) {
  const [rooms, setRooms] = useState<ChatRoom[]>([])
  const [loadingRooms, setLoadingRooms] = useState(true)
  const [roomsError, setRoomsError] = useState<string | null>(null)

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [messagesError, setMessagesError] = useState<string | null>(null)

  const [refreshing, setRefreshing] = useState(false)
  const [authSequence, setAuthSequence] = useState(1)

  // Invalidation generation refs and lifecycle state guards for synchronous cancellation
  const isMountedRef = useRef(true)
  const isAuthenticatedRef = useRef(true)
  const roomsGenRef = useRef(0)
  const messagesGenRef = useRef(0)
  const refreshGenRef = useRef(0)
  const selectedRoomIdRef = useRef<string | null>(null)

  const kelasSayaUrl = locale === "en" ? "/en/pembeli/kelas-saya" : "/pembeli/kelas-saya"
  const loginUrl = locale === "en"
    ? "/en/pembeli/login?next=/en/pembeli/riwayat-chat"
    : "/pembeli/login?next=/pembeli/riwayat-chat"

  // Load rooms with generation tracking and fail-closed handling
  const loadRooms = async () => {
    if (!isMountedRef.current || !isAuthenticatedRef.current) {
      return
    }

    const gen = ++roomsGenRef.current
    setLoadingRooms(true)
    setRoomsError(null)

    try {
      const data = await getChatRooms()
      if (!isMountedRef.current || !isAuthenticatedRef.current || roomsGenRef.current !== gen) {
        return
      }

      const validRooms = Array.isArray(data) ? data : []
      setRooms(validRooms)

      // If previously selected room is no longer in validRooms, revoke selection immediately
      const currentSelected = selectedRoomIdRef.current
      if (currentSelected && !validRooms.some((r) => r.id === currentSelected)) {
        selectedRoomIdRef.current = null
        setSelectedRoomId(null)
        setMessages([])
        messagesGenRef.current++
      }
    } catch {
      if (!isMountedRef.current || !isAuthenticatedRef.current || roomsGenRef.current !== gen) {
        return
      }

      setRooms([])
      setRoomsError("Gagal memuat daftar riwayat percakapan.")
      // Fail closed on error: clear selection and messages
      selectedRoomIdRef.current = null
      setSelectedRoomId(null)
      setMessages([])
      messagesGenRef.current++
    } finally {
      if (isMountedRef.current && isAuthenticatedRef.current && roomsGenRef.current === gen) {
        setLoadingRooms(false)
      }
    }
  }

  // Load messages for a specific room with strict generation and selection verification
  const loadMessagesForRoom = async (roomId: string) => {
    if (!isMountedRef.current || !isAuthenticatedRef.current) {
      return
    }

    const gen = ++messagesGenRef.current
    setLoadingMessages(true)
    setMessagesError(null)

    try {
      const data = await getRoomMessages(roomId)
      // Discard response if component unmounted, session changed, or selection switched
      if (
        !isMountedRef.current ||
        !isAuthenticatedRef.current ||
        messagesGenRef.current !== gen ||
        selectedRoomIdRef.current !== roomId
      ) {
        return
      }

      const validMessages = Array.isArray(data) ? data : []
      setMessages(validMessages)
    } catch {
      if (
        !isMountedRef.current ||
        !isAuthenticatedRef.current ||
        messagesGenRef.current !== gen ||
        selectedRoomIdRef.current !== roomId
      ) {
        return
      }

      setMessages([])
      setMessagesError("Gagal memuat pesan riwayat obrolan.")
    } finally {
      if (
        isMountedRef.current &&
        isAuthenticatedRef.current &&
        messagesGenRef.current === gen &&
        selectedRoomIdRef.current === roomId
      ) {
        setLoadingMessages(false)
      }
    }
  }

  // Room selection handler with synchronous request invalidation
  const handleSelectRoom = (roomId: string) => {
    if (!isMountedRef.current || !isAuthenticatedRef.current) {
      return
    }

    if (selectedRoomIdRef.current === roomId) return

    selectedRoomIdRef.current = roomId
    setSelectedRoomId(roomId)
    setMessages([])
    setMessagesError(null)
    messagesGenRef.current++

    loadMessagesForRoom(roomId)
  }

  // Deselect room (e.g. mobile back to list)
  const handleDeselectRoom = () => {
    selectedRoomIdRef.current = null
    if (!isMountedRef.current) return

    setSelectedRoomId(null)
    setMessages([])
    setMessagesError(null)
    messagesGenRef.current++
  }

  // Manual refresh handler with dedicated generation tracking
  const handleRefresh = async () => {
    if (!isMountedRef.current || !isAuthenticatedRef.current) {
      return
    }

    const gen = ++refreshGenRef.current
    setRefreshing(true)

    try {
      await loadRooms()
      if (
        !isMountedRef.current ||
        !isAuthenticatedRef.current ||
        refreshGenRef.current !== gen
      ) {
        return
      }

      const currentSelected = selectedRoomIdRef.current
      if (currentSelected) {
        await loadMessagesForRoom(currentSelected)
      }
    } finally {
      if (
        isMountedRef.current &&
        isAuthenticatedRef.current &&
        refreshGenRef.current === gen
      ) {
        setRefreshing(false)
      }
    }
  }

  // Initial and auth-scheduled room fetch
  useEffect(() => {
    // If unmounted or unauthenticated, block fresh request execution
    if (!isMountedRef.current || !isAuthenticatedRef.current) {
      return
    }
    loadRooms()
  }, [authSequence])

  // Auth lifecycle listener: fail closed, avoid callback deadlock, unsubscribe on unmount
  useEffect(() => {
    isMountedRef.current = true
    const supabase = createClient()
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // Guard against callbacks queued or received after unmount
      if (!isMountedRef.current) {
        return
      }

      // 1. Synchronously invalidate in-flight generation refs
      roomsGenRef.current++
      messagesGenRef.current++
      refreshGenRef.current++
      selectedRoomIdRef.current = null

      // 2. Fail closed on signout or unauthenticated session without awaiting queries in callback
      if (event === "SIGNED_OUT" || !session?.user) {
        isAuthenticatedRef.current = false
        if (isMountedRef.current) {
          setRooms([])
          setSelectedRoomId(null)
          setMessages([])
          setRoomsError(null)
          setMessagesError(null)
          setLoadingRooms(false)
          setLoadingMessages(false)
          setRefreshing(false)
        }
        window.location.href = loginUrl
        return
      }

      // 3. Authenticated session present: enable authenticated operations
      isAuthenticatedRef.current = true

      // Immediately clear stale session data and pending operation states before fresh fetch runs
      if (isMountedRef.current) {
        setRooms([])
        setSelectedRoomId(null)
        setMessages([])
        setRoomsError(null)
        setMessagesError(null)
        setLoadingMessages(false)
        setRefreshing(false)
      }

      // 4. Schedule safe asynchronous refetch via state/effect (avoid Supabase lock deadlock)
      setAuthSequence((seq) => seq + 1)
    })

    return () => {
      // Synchronously invalidate and disallow future continuation calls on unmount
      isMountedRef.current = false
      isAuthenticatedRef.current = false
      roomsGenRef.current++
      messagesGenRef.current++
      refreshGenRef.current++
      selectedRoomIdRef.current = null
      subscription.unsubscribe()
    }
  }, [loginUrl])

  const selectedRoom = rooms.find((r) => r.id === selectedRoomId)

  return (
    <div className="min-h-screen bg-[var(--color-bg)] text-[var(--color-ink)] flex flex-col font-sans">
      <MarketingHeader isLoggedIn={true} hasLmsAccess={false} />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-28 pb-12 sm:pb-16">
        {/* Top Header & Breadcrumb */}
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[var(--color-line-subtle)]">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Link
                href={kelasSayaUrl}
                prefetch={false}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Kembali ke Kelas Saya
              </Link>
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 text-slate-800 text-xs font-bold mb-2 border border-slate-200">
              <Lock className="w-3.5 h-3.5 text-slate-600" />
              Riwayat Chat Kelas (Hanya Baca)
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Riwayat Percakapan
            </h1>
            <p className="text-xs sm:text-sm text-[var(--color-ink-muted)] mt-1 max-w-2xl leading-relaxed">
              Arsip pesan diskusi kelas dan mentoring yang pernah Anda ikuti. Pengiriman pesan baru
              atau pembuatan ruang obrolan baru tidak tersedia untuk riwayat ini.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing || loadingRooms}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-white border border-[var(--color-line-subtle)] hover:bg-slate-50 transition-colors shadow-xs cursor-pointer disabled:opacity-50"
              title="Perbarui Riwayat"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-slate-600 ${refreshing || loadingRooms ? "animate-spin" : ""}`}
              />
              Perbarui
            </button>
          </div>
        </div>

        {/* Informational Read-Only Banner */}
        <div className="mb-6 p-4 rounded-2xl bg-amber-50/80 border border-amber-200/80 flex items-start gap-3">
          <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-900 leading-relaxed">
            <span className="font-bold">Akses Riwayat Terbatas:</span> Anda dapat membaca kembali
            seluruh pesan dan materi obrolan dari ruang kelas sah yang pernah Anda ikuti. Mode ini
            bersifat hanya baca (read-only); formulir pengiriman dan kontak baru tidak aktif.
          </div>
        </div>

        {/* Chat Split Container */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col md:flex-row min-h-[560px]">
          {/* Left Column: Room List (Visible on mobile if no room selected; always visible on desktop) */}
          <div
            className={`w-full md:w-80 lg:w-96 border-r border-slate-200 flex flex-col ${
              selectedRoomId !== null ? "hidden md:flex" : "flex"
            }`}
          >
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-slate-600" />
                <h2 className="text-sm font-bold text-slate-800">Daftar Percakapan</h2>
              </div>
              <span className="text-xs px-2 py-0.5 bg-slate-200 text-slate-700 font-semibold rounded-full">
                {rooms.length}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {loadingRooms ? (
                <div className="p-8 text-center text-xs text-slate-400 flex flex-col items-center justify-center gap-2">
                  <RefreshCw className="w-5 h-5 animate-spin text-slate-400" />
                  <span>Memuat daftar obrolan...</span>
                </div>
              ) : roomsError ? (
                <div className="p-6 text-center text-xs text-rose-600 flex flex-col items-center justify-center gap-3">
                  <AlertCircle className="w-6 h-6 text-rose-500" />
                  <p>{roomsError}</p>
                  <button
                    type="button"
                    onClick={loadRooms}
                    className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold rounded-lg border border-rose-200"
                  >
                    Coba Lagi
                  </button>
                </div>
              ) : rooms.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 flex flex-col items-center justify-center gap-3">
                  <MessageCircle className="w-8 h-8 text-slate-300" />
                  <div>
                    <p className="font-semibold text-slate-700 mb-1">Belum Ada Riwayat Obrolan</p>
                    <p className="text-slate-400 text-[11px] leading-relaxed">
                      Tidak ditemukan ruang pesan aktif maupun arsip obrolan yang terdaftar pada akun Anda.
                    </p>
                  </div>
                </div>
              ) : (
                rooms.map((room) => {
                  const isSelected = room.id === selectedRoomId
                  const isGroup = room.type === "group"
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => handleSelectRoom(room.id)}
                      className={`w-full text-left p-4 transition-colors flex items-start gap-3 cursor-pointer ${
                        isSelected
                          ? "bg-sky-50/80 border-l-4 border-l-sky-600"
                          : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center shrink-0 text-slate-600 mt-0.5">
                        {isGroup ? (
                          <Users className="w-4 h-4 text-slate-700" />
                        ) : (
                          <User className="w-4 h-4 text-slate-700" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {room.name || (isGroup ? "Grup Kelas" : "Percakapan")}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded font-medium shrink-0">
                            {isGroup ? "Grup" : "Direct"}
                          </span>
                        </div>

                        <p className="text-xs text-slate-500 truncate">
                          {room.lastMessage || "Belum ada pesan"}
                        </p>

                        {room.lastMessageTime && (
                          <div className="flex items-center gap-1 text-[10px] text-slate-400 mt-1.5">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>
                              {new Date(room.lastMessageTime).toLocaleString(
                                locale === "en" ? "en-US" : "id-ID",
                                {
                                  dateStyle: "short",
                                  timeStyle: "short",
                                }
                              )}
                            </span>
                          </div>
                        )}
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </div>

          {/* Right Column: Messages Thread (Visible on mobile if room selected; always visible on desktop) */}
          <div
            className={`flex-1 flex flex-col bg-slate-50/30 ${
              selectedRoomId === null ? "hidden md:flex" : "flex"
            }`}
          >
            {selectedRoomId === null ? (
              /* No Room Selected Placeholder */
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
                <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mb-4 text-slate-400">
                  <MessageSquare className="w-8 h-8" />
                </div>
                <h3 className="text-sm font-bold text-slate-700 mb-1">
                  Pilih Ruang Percakapan
                </h3>
                <p className="text-xs text-slate-500 max-w-sm leading-relaxed">
                  Pilih salah satu ruang pesan dari daftar di sebelah kiri untuk melihat arsip dan
                  riwayat obrolan lengkap.
                </p>
              </div>
            ) : (
              /* Selected Room Thread */
              <div className="flex-1 flex flex-col h-full">
                {/* Thread Header */}
                <div className="p-4 border-b border-slate-200 bg-white flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={handleDeselectRoom}
                      className="md:hidden inline-flex items-center justify-center p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                      title="Kembali ke Daftar Percakapan"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>

                    <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                      {selectedRoom?.type === "group" ? (
                        <Users className="w-4 h-4" />
                      ) : (
                        <User className="w-4 h-4" />
                      )}
                    </div>

                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 truncate">
                        {selectedRoom?.name || "Ruang Percakapan"}
                      </h3>
                      <p className="text-[11px] text-slate-500 truncate">
                        {selectedRoom?.type === "group" ? "Arsip Diskusi Grup" : "Arsip Pesan Langsung"}
                      </p>
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold border border-slate-200 shrink-0">
                    <Lock className="w-3 h-3 text-slate-500" />
                    <span>Hanya Baca</span>
                  </div>
                </div>

                {/* Messages Body */}
                <div className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-4">
                  {loadingMessages ? (
                    <div className="py-16 text-center text-xs text-slate-400 flex flex-col items-center justify-center gap-2">
                      <RefreshCw className="w-5 h-5 animate-spin text-slate-400" />
                      <span>Memuat riwayat pesan...</span>
                    </div>
                  ) : messagesError ? (
                    <div className="py-12 text-center text-xs text-rose-600 flex flex-col items-center justify-center gap-2">
                      <AlertCircle className="w-6 h-6 text-rose-500" />
                      <p>{messagesError}</p>
                      <button
                        type="button"
                        onClick={() => loadMessagesForRoom(selectedRoomId)}
                        className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold rounded-lg border border-rose-200"
                      >
                        Coba Lagi
                      </button>
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="py-16 text-center text-xs text-slate-400 flex flex-col items-center justify-center gap-2">
                      <MessageCircle className="w-8 h-8 text-slate-300" />
                      <p>Belum ada pesan yang tercatat dalam ruang ini.</p>
                    </div>
                  ) : (
                    messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${msg.isMe ? "items-end" : "items-start"}`}
                      >
                        <div className="flex items-center gap-2 mb-1 px-1">
                          <span className="text-[11px] font-semibold text-slate-600">
                            {msg.isMe ? "Anda" : msg.sender_name}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {new Date(msg.created_at).toLocaleTimeString(
                              locale === "en" ? "en-US" : "id-ID",
                              { hour: "2-digit", minute: "2-digit" }
                            )}
                          </span>
                        </div>

                        <div
                          className={`max-w-[85%] sm:max-w-md rounded-2xl px-4 py-2.5 text-xs leading-relaxed break-words whitespace-pre-wrap shadow-2xs ${
                            msg.isMe
                              ? "bg-slate-900 text-white rounded-tr-xs"
                              : "bg-white text-slate-800 border border-slate-200 rounded-tl-xs"
                          }`}
                        >
                          {msg.content}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Fixed Read-Only Banner replacing Composer */}
                <div className="p-3 sm:p-4 bg-slate-100/80 border-t border-slate-200">
                  <div className="flex items-center justify-center gap-2 text-xs font-semibold text-slate-600 py-1 text-center">
                    <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>
                      Mode Hanya Baca: Anda tidak dapat mengirim pesan baru di riwayat obrolan ini.
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      <FooterSection />
    </div>
  )
}
