"use client";

import React from "react";
import { MotionConfig } from "framer-motion";

/** Semua animasi framer-motion di marketing mengikuti pengaturan "kurangi gerakan" perangkat. */
export default function MotionPreferences({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
