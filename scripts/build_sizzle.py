#!/usr/bin/env python3
"""Assemble the current 45-second silent cars social reel from Playwright clips."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
EXPORTS = ROOT / "exports"
WORK = EXPORTS / "sizzle-work-720-v4"
METADATA_PATH = WORK / "cars-sizzle-v4-metadata.json"
SILENT_PATH = WORK / "cars-sizzle-v4-silent.mp4"
FINAL_PATH = EXPORTS / "cars-sizzle-x.mp4"
COVER_PATH = EXPORTS / "cars-sizzle-cover.jpg"
TARGET_DURATION = 45.0
OUTRO_DURATION = 4.0


def run(command: list[str]) -> None:
    print(" ".join(command))
    subprocess.run(command, cwd=ROOT, check=True)


if not METADATA_PATH.exists():
    raise SystemExit(f"Missing {METADATA_PATH}; run node scripts/capture_sizzle.mjs first")
metadata = json.loads(METADATA_PATH.read_text())
clips = metadata["clips"]
expected = [
    "engine-hook",
    "engine-burn",
    "four-cylinder",
    "whole-drivetrain",
    "gear-shift",
    "differential",
    "simulator-drive",
    "simulator-trace",
]
if [clip["name"] for clip in clips] != expected:
    raise SystemExit("Capture metadata has an unexpected clip order")

for clip in clips:
    raw = WORK / clip["file"]
    if not raw.exists():
        raise SystemExit(f"Missing raw clip: {raw}")
if not (WORK / "outro.png").exists():
    raise SystemExit(f"Missing {WORK / 'outro.png'}")

# Preserve the previous published local deliverables once, then refresh the
# stable filenames used for sharing.
if FINAL_PATH.exists() and not (EXPORTS / "cars-sizzle-x-v1.mp4").exists():
    shutil.copy2(FINAL_PATH, EXPORTS / "cars-sizzle-x-v1.mp4")
if COVER_PATH.exists() and not (EXPORTS / "cars-sizzle-cover-v1.jpg").exists():
    shutil.copy2(COVER_PATH, EXPORTS / "cars-sizzle-cover-v1.jpg")
if FINAL_PATH.exists() and not (EXPORTS / "cars-sizzle-x-v2.mp4").exists():
    shutil.copy2(FINAL_PATH, EXPORTS / "cars-sizzle-x-v2.mp4")
if COVER_PATH.exists() and not (EXPORTS / "cars-sizzle-cover-v2.jpg").exists():
    shutil.copy2(COVER_PATH, EXPORTS / "cars-sizzle-cover-v2.jpg")
if FINAL_PATH.exists() and not (EXPORTS / "cars-sizzle-x-v3.mp4").exists():
    shutil.copy2(FINAL_PATH, EXPORTS / "cars-sizzle-x-v3.mp4")
if COVER_PATH.exists() and not (EXPORTS / "cars-sizzle-cover-v3.jpg").exists():
    shutil.copy2(COVER_PATH, EXPORTS / "cars-sizzle-cover-v3.jpg")
if FINAL_PATH.exists() and not (EXPORTS / "cars-sizzle-x-v4.mp4").exists():
    shutil.copy2(FINAL_PATH, EXPORTS / "cars-sizzle-x-v4.mp4")
if COVER_PATH.exists() and not (EXPORTS / "cars-sizzle-cover-v4.jpg").exists():
    shutil.copy2(COVER_PATH, EXPORTS / "cars-sizzle-cover-v4.jpg")
if FINAL_PATH.exists() and not (EXPORTS / "cars-sizzle-x-v5.mp4").exists():
    shutil.copy2(FINAL_PATH, EXPORTS / "cars-sizzle-x-v5.mp4")
if COVER_PATH.exists() and not (EXPORTS / "cars-sizzle-cover-v5.jpg").exists():
    shutil.copy2(COVER_PATH, EXPORTS / "cars-sizzle-cover-v5.jpg")

ffmpeg = ["ffmpeg", "-y", "-hide_banner"]
for clip in clips:
    ffmpeg.extend(["-i", str(WORK / clip["file"])])
ffmpeg.extend(["-loop", "1", "-t", str(OUTRO_DURATION), "-i", str(WORK / "outro.png")])

filters: list[str] = []
labels: list[str] = []
for index, clip in enumerate(clips):
    label = f"v{index}"
    labels.append(f"[{label}]")
    source_duration = clip["duration"]
    speed_expression = "PTS-STARTPTS"
    if clip["name"] in {"gear-shift", "simulator-trace"}:
        raw_duration = float(
            subprocess.check_output(
                [
                    "ffprobe", "-v", "error", "-show_entries", "format=duration",
                    "-of", "default=nw=1:nk=1", str(WORK / clip["file"]),
                ],
                text=True,
            )
        )
        source_duration = max(clip["duration"], raw_duration - clip["trimStart"] - 0.6)
        speed_expression = f"(PTS-STARTPTS)*{clip['duration'] / source_duration:.8f}"
    filters.append(
        f"[{index}:v]trim=start={clip['trimStart']}:duration={source_duration},"
        f"setpts={speed_expression},fps=30,scale=1280:720:flags=lanczos,"
        f"setsar=1,format=yuv420p[{label}]"
    )

outro_index = len(clips)
labels.append("[voutro]")
filters.append(
    f"[{outro_index}:v]trim=duration={OUTRO_DURATION},setpts=PTS-STARTPTS,fps=30,"
    "scale=1280:720:flags=lanczos,setsar=1,format=yuv420p[voutro]"
)
filters.append(f"{''.join(labels)}concat=n={len(labels)}:v=1:a=0[outv]")

ffmpeg.extend(
    [
        "-filter_complex",
        ";".join(filters),
        "-map",
        "[outv]",
        "-c:v",
        "libx264",
        "-preset",
        "slow",
        "-crf",
        "18",
        "-profile:v",
        "high",
        "-level",
        "4.0",
        "-pix_fmt",
        "yuv420p",
        "-r",
        "30",
        "-t",
        str(TARGET_DURATION),
        "-movflags",
        "+faststart",
        "-an",
        str(SILENT_PATH),
    ]
)
run(ffmpeg)

shutil.copy2(SILENT_PATH, FINAL_PATH)

run(
    [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-ss",
        "11.5",
        "-i",
        str(FINAL_PATH),
        "-frames:v",
        "1",
        "-q:v",
        "2",
        str(COVER_PATH),
    ]
)

probe = json.loads(
    subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_streams",
            "-show_format",
            "-of",
            "json",
            str(FINAL_PATH),
        ],
        text=True,
    )
)
duration = float(probe["format"]["duration"])
video = next(stream for stream in probe["streams"] if stream["codec_type"] == "video")
if not 44.85 <= duration <= 45.15:
    raise SystemExit(f"Unexpected final duration: {duration:.3f}s")
if (video["codec_name"], video["width"], video["height"], video["pix_fmt"]) != (
    "h264",
    1280,
    720,
    "yuv420p",
):
    raise SystemExit(f"Unexpected video stream: {video}")
if any(stream["codec_type"] == "audio" for stream in probe["streams"]):
    raise SystemExit("Final reel unexpectedly contains an audio stream")

metadata["final"] = {
    "path": str(FINAL_PATH.relative_to(ROOT)),
    "duration": duration,
    "video": {
        "codec": video["codec_name"],
        "width": video["width"],
        "height": video["height"],
        "frameRate": video["avg_frame_rate"],
        "pixelFormat": video["pix_fmt"],
    },
    "audio": None,
}
METADATA_PATH.write_text(json.dumps(metadata, indent=2) + "\n")

print(f"wrote {FINAL_PATH}")
print(f"wrote {COVER_PATH}")
