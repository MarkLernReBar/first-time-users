// Hybrid Video-Native (H.264/WebM MP4 + Audio) muxer and audio telemetry analyzer.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { findFfmpeg } from './darkroom.mjs';

/**
 * Muxes a sequence of saved JPEG frames (and optional WAV/PCM audio) into a compact H.264 MP4 clip.
 * Preserves actual inter-frame timestamps using ffmpeg concat demuxer so motion cadence is exact.
 */
export function muxStepMp4({ filmDir, frames = [], outPath, audioPath = null } = {}) {
  const ff = findFfmpeg();
  if (!ff || frames.length < 2) return null;

  const listPath = path.join(filmDir, 'concat.txt');
  const lines = [];
  for (let i = 0; i < frames.length; i++) {
    const abs = path.join(filmDir, frames[i].f);
    if (!fs.existsSync(abs)) continue;
    const nextT = i + 1 < frames.length ? frames[i + 1].t : frames[i].t + 120;
    const durSec = Math.max(0.033, Math.min(2.0, (nextT - frames[i].t) / 1000));
    lines.push(`file '${abs.replace(/'/g, "'\\''")}'`);
    lines.push(`duration ${durSec.toFixed(4)}`);
  }
  if (lines.length < 2) return null;
  // Concat demuxer requires repeating the final file without duration.
  const lastAbs = path.join(filmDir, frames.at(-1).f);
  lines.push(`file '${lastAbs.replace(/'/g, "'\\''")}'`);
  fs.writeFileSync(listPath, lines.join('\n') + '\n');

  const args = [
    '-y',
    '-v', 'error',
    '-f', 'concat',
    '-safe', '0',
    '-i', listPath,
  ];
  if (audioPath && fs.existsSync(audioPath)) {
    args.push('-i', audioPath, '-c:a', 'aac', '-b:a', '96k', '-shortest');
  }
  args.push(
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    '-preset', 'veryfast',
    '-crf', '26',
    '-movflags', '+faststart',
    outPath
  );

  try {
    execFileSync(ff, args, { stdio: 'ignore', timeout: 15000 });
    return fs.existsSync(outPath) ? outPath : null;
  } catch {
    return null;
  } finally {
    try { fs.unlinkSync(listPath); } catch {}
  }
}

/**
 * Summarizes captured audio events (Web Audio API meter or OS loopback) into human-readable captions
 * and detects unexpected autoplay or loud spikes.
 */
export function summarizeAudioEvents(events = [], { userInitiatedMedia = false } = {}) {
  if (!events.length) return { has_audio: false, autoplay_warning: false, captions: [], peak_db: null };
  let peakDb = -Infinity;
  const captions = [];
  let autoplayWarning = false;

  for (const e of events) {
    const db = typeof e.db === 'number' ? e.db : -18;
    if (db > peakDb) peakDb = db;
    const at = typeof e.at === 'number' ? `+${(e.at / 1000).toFixed(2)}s` : '+0.00s';
    const label = e.label || (e.kind === 'media_play' ? 'audio started playing' : 'sound cue');
    captions.push(`[${at}: ${label} (${Math.round(db)} dB)]`);
    if (e.kind === 'autoplay' || (e.kind === 'media_play' && !userInitiatedMedia && db > -25)) {
      autoplayWarning = true;
    }
  }

  return {
    has_audio: true,
    autoplay_warning: autoplayWarning,
    peak_db: peakDb === -Infinity ? null : +peakDb.toFixed(1),
    captions: captions.slice(0, 8),
  };
}

/**
 * Hybrid Video-Native / Contact-Strip media negotiation.
 * Always pairs motion media with crisp after.jpg and verbalized wait text.
 */
export function selectVisitorMedia({ videoNative = false, mp4Path = null, stripBase64 = null, afterBase64, audioSummary = null } = {}) {
  const images = [];
  const notes = [];
  let mp4 = null;

  if (videoNative && mp4Path && fs.existsSync(mp4Path)) {
    mp4 = mp4Path;
    notes.push(`Video clip of what happened (10-15 fps): ${mp4Path}`);
    images.push(afterBase64);
  } else {
    if (stripBase64) images.push(stripBase64);
    images.push(afterBase64);
  }

  if (audioSummary?.has_audio) {
    notes.push(`Audio heard: ${audioSummary.captions.join(' ')}`);
    if (audioSummary.autoplay_warning) {
      notes.push('Sound started playing unexpectedly on its own.');
    }
  }

  return { images, mp4, notes };
}
