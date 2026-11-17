"""Encode captured PNGs with a global palette and exact 50 ms GIF frames.
Requires Pillow and either ffmpeg on PATH or the imageio-ffmpeg package.
"""
from pathlib import Path
import json
import shutil
import subprocess

root = Path(__file__).resolve().parent
meta = json.loads((root / 'capture-info.json').read_text())
frames = Path(meta['framesDir'])
ffmpeg = shutil.which('ffmpeg')
if not ffmpeg:
    import imageio_ffmpeg
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
source = ['-framerate', str(meta['fps']), '-i', str(frames / '%04d.png')]
gif = root / 'catalog-observatory-tour.gif'
video = root / 'catalog-observatory-tour.mp4'
subprocess.run([ffmpeg, '-hide_banner', '-loglevel', 'warning', '-y', *source,
    '-filter_complex', '[0:v]split[a][b];[a]palettegen=stats_mode=diff:reserve_transparent=1[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle',
    '-loop', '0', str(gif)], check=True)
subprocess.run([ffmpeg, '-hide_banner', '-loglevel', 'warning', '-y', *source,
    '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(video)], check=True)
from PIL import Image
with Image.open(gif) as image:
    duration = 0
    for i in range(image.n_frames):
        image.seek(i)
        duration += image.info.get('duration', 0)
    assert image.n_frames == meta['fps'] * meta['durationSeconds'], image.n_frames
    assert duration == meta['durationSeconds'] * 1000, duration
    assert list(image.size) == meta['size']
    validation = {'frames': image.n_frames, 'durationMs': duration, 'size': image.size,
                  'gifBytes': gif.stat().st_size, 'mp4Bytes': video.stat().st_size}
(root / 'encoding-info.json').write_text(json.dumps(validation, indent=2) + '\n')
print(json.dumps(validation))
