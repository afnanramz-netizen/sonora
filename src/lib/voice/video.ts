/**
 * The camera side of a call. The mesh sends a separate copy of the picture to
 * every other person, so the picture is small and gets smaller as more join.
 */
export const CAMERA_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 640 },
  height: { ideal: 360 },
  frameRate: { ideal: 24, max: 30 },
  facingMode: "user",
};

/** What one person's upload is shared out of, for video. */
const VIDEO_UPLOAD_BPS = 1_500_000;
const MOST_PER_PERSON_BPS = 600_000;
const LEAST_PER_PERSON_BPS = 180_000;

export function videoBitrateFor(others: number): number {
  const share = VIDEO_UPLOAD_BPS / Math.max(1, others);
  return Math.round(Math.min(MOST_PER_PERSON_BPS, Math.max(LEAST_PER_PERSON_BPS, share)));
}

/**
 * The video formats to put in an offer: VP8 and H.264 (every browser has one of
 * them) with their retransmission format. A browser's full list would make the
 * offer too large for a signaling message (16 KB). Null when the browser cannot
 * say, which leaves its own list.
 */
export function videoCodecsToOffer(
  capabilities: { codecs: { mimeType: string }[] } | null = typeof RTCRtpReceiver !== "undefined" ? (RTCRtpReceiver.getCapabilities?.("video") ?? null) : null,
): RTCRtpCodec[] | null {
  if (!capabilities) return null;
  const wanted = capabilities.codecs.filter((codec) => /^video\/(vp8|h264|rtx)$/i.test(codec.mimeType)) as RTCRtpCodec[];
  return wanted.some((codec) => !/rtx$/i.test(codec.mimeType)) ? wanted : null;
}
