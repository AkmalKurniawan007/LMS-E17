"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";

type RevealProps = {
  as?: "div" | "p" | "h2";
  delay?: number;
  y?: number;
  duration?: number;
  margin?: `${number}px`;
  className?: string;
  children?: React.ReactNode;
};

/**
 * Animasi muncul saat di-scroll. Hanya pembungkus ini yang dijalankan di browser;
 * isi section tetap dirender di server sehingga JavaScript halaman lebih kecil.
 */
export default function Reveal({ as = "div", delay = 0, y = 16, duration = 0.6, margin = "-80px", className, children }: RevealProps) {
  const reduce = useReducedMotion();
  const props = {
    initial: reduce ? { opacity: 1, y: 0 } : { opacity: 0, y },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, margin },
    transition: { duration: reduce ? 0 : duration, ease: "easeOut" as const, delay: reduce ? 0 : delay },
    className,
    children,
  };
  if (as === "p") return <motion.p {...props} />;
  if (as === "h2") return <motion.h2 {...props} />;
  return <motion.div {...props} />;
}
