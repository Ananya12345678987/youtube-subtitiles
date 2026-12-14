"""
yt_subs.py - make English subtitles (.srt) for a YouTube video that has no captions.

Usage:
    python yt_subs.py "https://www.youtube.com/watch?v=XXXX"
    python yt_subs.py "URL" --model medium --video
"""
import argparse
import os
import sys

import av
import numpy as np
import yt_dlp
from faster_whisper import WhisperModel


def srt_time(seconds):
    """Turn 83.5 seconds into the SRT format 00:01:23,500."""
    ms = int(round(seconds * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s:02},{ms:03}"


def load_audio(path):
    """Decode the audio file into 16 kHz mono numbers, the format Whisper expects."""
    resampler = av.audio.resampler.AudioResampler(format="s16", layout="mono", rate=16000)
    chunks = []
    with av.open(path) as container:
        stream = container.streams.audio[0]
        for frame in container.decode(stream):
            for f in resampler.resample(frame):
                chunks.append(f.to_ndarray().reshape(-1))
        for f in resampler.resample(None):  # flush whatever is left
            chunks.append(f.to_ndarray().reshape(-1))
    return np.concatenate(chunks).astype(np.float32) / 32768.0


def download(url, out_dir, want_video):
    """Download audio (or a single-file mp4 if want_video) and return (path, title)."""
    os.makedirs(out_dir, exist_ok=True)
    opts = {
        # 'best[ext=mp4]' = one file with video+audio, so no ffmpeg merging needed
        "format": "best[ext=mp4]/best" if want_video else "bestaudio/best",
        "outtmpl": os.path.join(out_dir, "%(title).80s [%(id)s].%(ext)s"),
        "restrictfilenames": False,
        "noplaylist": True,
    }
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=True)
        return ydl.prepare_filename(info), info.get("title", "video")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("url")
    p.add_argument("--model", default="small",
                   help="tiny/base/small/medium/large-v3 (bigger = better but slower)")
    p.add_argument("--video", action="store_true",
                   help="also keep the video so you can watch it with the subtitles")
    p.add_argument("--out", default="output")
    args = p.parse_args()

    print("Downloading...")
    media_path, title = download(args.url, args.out, args.video)

    print(f"Loading Whisper model '{args.model}' (first run downloads it)...")
    # int8 on CPU keeps memory low and works on any laptop
    model = WhisperModel(args.model, device="cpu", compute_type="int8")

    print("Transcribing + translating to English (this can take a while)...")
    # task="translate" makes Whisper output English whatever language is spoken
    segments, info = model.transcribe(
        load_audio(media_path), task="translate", vad_filter=True, beam_size=5
    )
    print(f"Detected spoken language: {info.language}")

    srt_path = os.path.splitext(media_path)[0] + ".srt"
    with open(srt_path, "w", encoding="utf-8") as f:
        for i, seg in enumerate(segments, start=1):
            f.write(f"{i}\n{srt_time(seg.start)} --> {srt_time(seg.end)}\n{seg.text.strip()}\n\n")
            print(f"  {srt_time(seg.end)}", end="\r")  # live progress

        print(f"\nDone! Subtitles: {srt_path}")
    if not args.video:
        os.remove(media_path)  # audio isn't needed any more, so free the space


if __name__ == "__main__":
    sys.exit(main())
