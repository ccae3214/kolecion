"use client";

import { useState } from 'react';
import styles from './HrWorkerLearning.module.css';

// 單元講解影片播放器：檔案不存在（尚未放入 public/videos/）時整段隱藏。
export default function HrUnitVideo({ src, title, onPlay }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  return <div className={styles.section}>
    <h4>{title}</h4>
    <video
      className={styles.unitVideo}
      src={src}
      controls
      playsInline
      preload="metadata"
      onPlay={onPlay}
      onError={() => setFailed(true)}
    />
  </div>;
}
