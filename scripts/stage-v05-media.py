r"""
Stages neutral-ID WebP background copies from read-only original artwork (H:\soda\...)
and synthesizes studio-clean antique Ogg Vorbis audio assets (3 looping BGM moods,
2 looping ambience beds, 5 foley SFX) into frontend/public/media/v0.1/, then updates
manifest.demo.json cleanly.
"""
import io
import json
import math
import pathlib
import numpy as np
from PIL import Image
from scipy import signal
import soundfile as sf

REPO = pathlib.Path(r"E:\个人开发项目\跑团开发")
MEDIA_DIR = REPO / "frontend" / "public" / "media" / "v0.1"
AUDIO_DIR = MEDIA_DIR / "audio"
MANIFEST_PATH = MEDIA_DIR / "manifest.demo.json"
BG_SOURCE_DIR = pathlib.Path(r"H:\soda\02-角色与世界观\哀鸿\原始素材\美术资源\01_背景")

SR = 44100
RNG = np.random.default_rng(16490210)


def stage_backgrounds() -> dict:
    specs = [
        ("bg_pox_temple", "破庙.png", 0.5, 0.48),
        ("bg_huode_temple", "破庙外景城破阴.png", 0.5, 0.46),
        ("bg_observation_ward", "客房.png", 0.5, 0.48),
        ("bg_city_street", "王家大院街道.png", 0.5, 0.45),
        ("bg_prince_residence", "王家大院.png", 0.5, 0.44),
        ("bg_grooming_room", "花魁房间.png", 0.5, 0.48),
        ("bg_outside_beijing", "郊外阴.png", 0.5, 0.42),
        ("bg_river_ferry", "泰州渡口.png", 0.5, 0.44),
    ]
    entries = {}
    for asset_id, src_name, fx, fy in specs:
        src = BG_SOURCE_DIR / src_name
        dst = MEDIA_DIR / f"{asset_id}.webp"
        if not src.exists():
            raise FileNotFoundError(f"Missing original background: {src}")
        with Image.open(src) as im:
            rgb = im.convert("RGB")
            w, h = rgb.size
            if w > 1920:
                nh = int(h * 1920 / w)
                rgb = rgb.resize((1920, nh), Image.Resampling.LANCZOS)
                w, h = rgb.size
            rgb.save(dst, "WEBP", quality=82, method=6)
        size_kb = dst.stat().st_size / 1024
        print(f"  [BG] {asset_id}.webp ({w}x{h}, {size_kb:.1f} KB)")
        entries[asset_id] = {
            "asset_id": asset_id,
            "kind": "background",
            "url": f"./media/v0.1/{asset_id}.webp",
            "width": w,
            "height": h,
            "orientation": "landscape",
            "focal_x": fx,
            "focal_y": fy,
            "is_temporary_demo": True,
            "version": "demo-v0.2",
        }
    return entries


def karplus_guqin(freq: float, duration: float, amp: float = 0.25, brightness: float = 0.55, harmonic: bool = False) -> np.ndarray:
    """Physically modeled plucked silk-string guqin / guzheng tone with warm wooden body resonance."""
    n_samples = int(duration * SR)
    period = max(8, int(round(SR / freq)))
    # Plucked excitation: band-limited noise burst + soft triangle impulse
    exc = RNG.standard_normal(period) * 0.65 + np.sin(np.linspace(0, np.pi, period)) * 0.35
    b_init, a_init = signal.butter(2, min(0.45, (freq * (3.5 if harmonic else 5.5)) / (SR / 2)), btype="low")
    buf = signal.lfilter(b_init, a_init, exc).astype(np.float64)
    buf -= np.mean(buf)

    out = np.zeros(n_samples, dtype=np.float64)
    decay = 0.9965 if harmonic else (0.992 + 0.0055 * brightness)
    alpha = 0.32 + 0.36 * brightness
    idx = 0
    prev = buf[-1]
    for i in range(n_samples):
        cur = buf[idx]
        out[i] = cur
        nxt = decay * (alpha * cur + (1.0 - alpha) * prev)
        prev = cur
        buf[idx] = nxt
        idx += 1
        if idx >= period:
            idx = 0

    # Gentle attack & wooden body warmth (soften harsh upper edge)
    attack = min(n_samples, int(0.012 * SR))
    out[:attack] *= np.linspace(0.0, 1.0, attack) ** 0.7
    release = min(n_samples, int(0.35 * SR))
    out[-release:] *= np.linspace(1.0, 0.0, release) ** 1.4
    b_body, a_body = signal.butter(2, min(0.45, 2600 / (SR / 2)), btype="low")
    out = signal.lfilter(b_body, a_body, out)
    peak = np.max(np.abs(out)) + 1e-9
    return (out / peak) * amp


def breathy_xiao(freq: float, duration: float, amp: float = 0.14) -> np.ndarray:
    """Warm Chinese bamboo xiao flute note with gentle vibrato and breath chiff."""
    n = int(duration * SR)
    t = np.arange(n, dtype=np.float64) / SR
    # Subtle natural vibrato entering after 0.45s
    vib_env = np.clip((t - 0.45) / 0.8, 0.0, 1.0)
    inst_f = freq * (1.0 + 0.0045 * vib_env * np.sin(2 * np.pi * 4.7 * t))
    phase = 2 * np.pi * np.cumsum(inst_f) / SR
    tone = (
        0.74 * np.sin(phase)
        + 0.18 * np.sin(2 * phase + 0.2)
        + 0.06 * np.sin(3 * phase)
        + 0.02 * np.sin(4 * phase)
    )
    # Filtered breath air component
    noise = RNG.standard_normal(n)
    lo = max(0.005, (freq * 0.7) / (SR / 2))
    hi = min(0.45, (freq * 2.8) / (SR / 2))
    b, a = signal.butter(2, [lo, hi], btype="band")
    breath = signal.lfilter(b, a, noise) * 0.12

    env = np.ones(n, dtype=np.float64)
    atk = min(n // 3, int(0.42 * SR))
    rel = min(n // 2, int(0.85 * SR))
    env[:atk] = np.sin(np.linspace(0, np.pi / 2, atk)) ** 1.3
    env[-rel:] = np.cos(np.linspace(0, np.pi / 2, rel)) ** 1.5
    sig = (tone + breath) * env
    peak = np.max(np.abs(sig)) + 1e-9
    return (sig / peak) * amp


def apply_stereo_hall_reverb(mono: np.ndarray, wet: float = 0.34) -> np.ndarray:
    """Clean, warm multi-tap antique wooden hall stereo reverb."""
    n = len(mono)
    left = mono.copy()
    right = mono.copy()
    taps_l = [(0.031, 0.28), (0.067, 0.22), (0.113, 0.17), (0.179, 0.13), (0.263, 0.09), (0.373, 0.06), (0.521, 0.04)]
    taps_r = [(0.037, 0.27), (0.073, 0.21), (0.127, 0.16), (0.193, 0.12), (0.281, 0.09), (0.397, 0.06), (0.547, 0.04)]
    rev_l = np.zeros(n, dtype=np.float64)
    rev_r = np.zeros(n, dtype=np.float64)
    for delay_s, g in taps_l:
        d = int(delay_s * SR)
        if d < n:
            rev_l[d:] += mono[:-d] * g
    for delay_s, g in taps_r:
        d = int(delay_s * SR)
        if d < n:
            rev_r[d:] += mono[:-d] * g
    b, a = signal.butter(2, 2200 / (SR / 2), btype="low")
    rev_l = signal.lfilter(b, a, rev_l)
    rev_r = signal.lfilter(b, a, rev_r)
    stereo = np.stack([left * (1 - wet * 0.4) + rev_l * wet, right * (1 - wet * 0.4) + rev_r * wet], axis=1)
    return stereo


def make_seamless_loop(stereo: np.ndarray, xfade_sec: float = 3.0) -> np.ndarray:
    """Wrap tail into head via equal-power crossfade so loop seam is completely inaudible."""
    xf = int(xfade_sec * SR)
    total = len(stereo) - xf
    out = stereo[:total].copy()
    tail = stereo[total:]
    t = np.linspace(0.0, 1.0, xf)[:, None]
    out[:xf] = out[:xf] * np.sin(t * np.pi / 2) + tail * np.cos(t * np.pi / 2)
    peak = np.max(np.abs(out)) + 1e-9
    if peak > 0.72:
        out = out * (0.72 / peak)
    return out.astype(np.float32)


def compose_bgm(notes, xiao_notes, duration_sec: float, drone_freqs, reverb_wet: float = 0.36) -> np.ndarray:
    xfade = 3.5
    n = int((duration_sec + xfade) * SR)
    t = np.arange(n, dtype=np.float64) / SR
    mix = np.zeros(n, dtype=np.float64)

    # Whisper-soft silk drone bed
    for idx, f in enumerate(drone_freqs):
        lfo = 0.78 + 0.22 * np.sin(2 * np.pi * (0.045 + idx * 0.017) * t + idx * 1.1)
        mix += (0.028 if idx == 0 else 0.014) * lfo * np.sin(2 * np.pi * f * t)

    for start_s, freq, dur, amp, bright, harm in notes:
        i0 = int(start_s * SR)
        tone = karplus_guqin(freq, dur, amp=amp, brightness=bright, harmonic=harm)
        i1 = min(n, i0 + len(tone))
        if i1 > i0:
            mix[i0:i1] += tone[: i1 - i0]

    for start_s, freq, dur, amp in xiao_notes:
        i0 = int(start_s * SR)
        tone = breathy_xiao(freq, dur, amp=amp)
        i1 = min(n, i0 + len(tone))
        if i1 > i0:
            mix[i0:i1] += tone[: i1 - i0]

    stereo = apply_stereo_hall_reverb(mix, wet=reverb_wet)
    return make_seamless_loop(stereo, xfade_sec=xfade)


def generate_audio_pack() -> dict:
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    # Traditional Chinese D pentatonic pitches (Hz)
    D3, E3, F3, G3, A3, B3, C4 = 146.83, 164.81, 174.61, 196.00, 220.00, 246.94, 261.63
    D4, E4, F4, G4, A4, B4, C5, D5, E5, A5 = 293.66, 329.63, 349.23, 392.00, 440.00, 493.88, 523.25, 587.33, 659.25, 880.00

    # 1. bgm_winter_snow: D-Yu (minor pentatonic: D, F, G, A, C) — crisp winter stillness
    winter_guqin = [
        (0.5, D3, 5.2, 0.22, 0.45, False), (1.8, A4, 3.6, 0.16, 0.55, True), (3.4, G4, 3.4, 0.14, 0.50, False),
        (5.5, F4, 4.2, 0.16, 0.45, False), (7.6, D4, 4.8, 0.18, 0.42, False),
        (10.2, A3, 4.6, 0.19, 0.40, False), (11.8, C5, 3.8, 0.15, 0.55, True), (13.6, A4, 3.6, 0.15, 0.48, False),
        (16.0, G4, 4.0, 0.15, 0.45, False), (18.4, F4, 4.4, 0.16, 0.40, False), (20.8, D4, 5.0, 0.18, 0.40, False),
        (23.5, D3, 5.5, 0.22, 0.42, False), (25.2, D5, 4.0, 0.14, 0.60, True), (27.4, C5, 3.4, 0.14, 0.52, False),
        (29.2, A4, 4.2, 0.16, 0.48, False), (32.0, G4, 3.6, 0.14, 0.45, False), (34.2, F4, 4.4, 0.15, 0.42, False),
        (36.8, A3, 4.8, 0.18, 0.42, False), (39.0, G4, 3.5, 0.14, 0.48, True), (41.2, D4, 5.2, 0.18, 0.40, False),
    ]
    winter_xiao = [
        (4.0, A4, 5.2, 0.085), (12.8, F4, 5.4, 0.08), (26.5, A4, 5.0, 0.085), (35.0, D4, 6.2, 0.075),
    ]
    bgm_winter = compose_bgm(winter_guqin, winter_xiao, 44.0, [D3, A3], reverb_wet=0.38)

    # 2. bgm_courtyard_whisper: intimate low guqin & hushed xiao (A-Yu / D-Shang warmth)
    courtyard_guqin = [
        (0.6, A3, 5.2, 0.20, 0.36, False), (2.4, E4, 4.0, 0.15, 0.42, False), (4.5, D4, 4.2, 0.15, 0.38, False),
        (7.2, C4, 4.6, 0.16, 0.35, False), (9.8, A3, 5.0, 0.18, 0.34, False),
        (12.6, G3, 4.8, 0.18, 0.34, False), (14.5, D4, 3.8, 0.14, 0.44, True), (16.8, E4, 4.0, 0.15, 0.40, False),
        (19.5, G4, 4.4, 0.14, 0.44, False), (22.0, E4, 4.6, 0.15, 0.38, False), (24.8, D4, 4.8, 0.16, 0.36, False),
        (27.8, A3, 5.4, 0.20, 0.35, False), (30.2, C4, 3.8, 0.14, 0.42, False), (32.8, D4, 4.2, 0.15, 0.40, False),
        (35.6, E4, 4.4, 0.14, 0.45, True), (38.5, A3, 5.6, 0.19, 0.34, False),
    ]
    courtyard_xiao = [
        (5.2, E4, 5.8, 0.095), (17.5, D4, 6.0, 0.09), (30.5, E4, 5.5, 0.085),
    ]
    bgm_courtyard = compose_bgm(courtyard_guqin, courtyard_xiao, 42.0, [A3 / 2, E3], reverb_wet=0.40)

    # 3. bgm_spring_thaw: D-Gong (bright warm pentatonic: D, E, F#, A, B) — reconciliation & snow melting
    Fs4, Fs5 = 369.99, 739.99
    spring_guqin = [
        (0.4, D3, 5.0, 0.20, 0.52, False), (1.4, A3, 4.2, 0.15, 0.50, False), (2.4, Fs4, 4.0, 0.16, 0.58, False),
        (4.0, A4, 3.8, 0.16, 0.60, True), (5.8, B4, 3.6, 0.14, 0.55, False), (7.6, A4, 4.2, 0.16, 0.52, False),
        (10.0, E3, 4.8, 0.18, 0.48, False), (11.4, B3, 3.8, 0.14, 0.50, False), (12.8, Fs4, 3.8, 0.15, 0.56, False),
        (14.8, E4, 4.2, 0.16, 0.50, False), (17.2, D4, 4.8, 0.18, 0.48, False),
        (20.0, G3, 5.0, 0.19, 0.48, False), (21.6, D4, 3.8, 0.15, 0.55, False), (23.2, B4, 4.0, 0.15, 0.62, True),
        (25.4, A4, 3.8, 0.16, 0.55, False), (27.6, Fs4, 4.2, 0.16, 0.52, False),
        (30.4, A3, 4.6, 0.18, 0.50, False), (32.0, E4, 3.8, 0.14, 0.54, False), (34.0, D5, 4.4, 0.14, 0.62, True),
        (36.4, A4, 4.0, 0.15, 0.52, False), (38.8, D4, 5.4, 0.19, 0.48, False),
    ]
    spring_xiao = [
        (3.6, Fs4, 5.4, 0.085), (15.5, A4, 5.2, 0.08), (26.2, Fs4, 5.6, 0.085), (34.8, A4, 5.2, 0.075),
    ]
    bgm_spring = compose_bgm(spring_guqin, spring_xiao, 42.0, [D3, A3, D4], reverb_wet=0.35)

    # 4. amb_winter_wind: soft natural snow-wind bed (24s seamless loop)
    dur_amb = 24.0
    xf_amb = 2.5
    n_amb = int((dur_amb + xf_amb) * SR)
    t_amb = np.arange(n_amb, dtype=np.float64) / SR
    white_l = RNG.standard_normal(n_amb)
    white_r = RNG.standard_normal(n_amb)
    # Smooth pink-ish snow wind with slow stereo gusts
    b_w, a_w = signal.butter(2, [95 / (SR / 2), 620 / (SR / 2)], btype="band")
    wind_l = signal.lfilter(b_w, a_w, white_l) * (0.55 + 0.35 * np.sin(2 * np.pi * 0.09 * t_amb) + 0.15 * np.sin(2 * np.pi * 0.21 * t_amb + 0.7))
    wind_r = signal.lfilter(b_w, a_w, white_r) * (0.55 + 0.35 * np.sin(2 * np.pi * 0.09 * t_amb + 0.9) + 0.15 * np.sin(2 * np.pi * 0.19 * t_amb + 1.8))
    # Whisper snow-crystal rustle
    b_s, a_s = signal.butter(2, [1800 / (SR / 2), 4200 / (SR / 2)], btype="band")
    snow_l = signal.lfilter(b_s, a_s, RNG.standard_normal(n_amb)) * 0.08
    snow_r = signal.lfilter(b_s, a_s, RNG.standard_normal(n_amb)) * 0.08
    amb_wind = make_seamless_loop(np.stack([wind_l + snow_l, wind_r + snow_r], axis=1) * 0.55, xfade_sec=xf_amb)

    # 5. amb_indoor_hearth: quiet winter room warmth + sparse delicate charcoal crackles
    b_r, a_r = signal.butter(2, [60 / (SR / 2), 260 / (SR / 2)], btype="band")
    room_l = signal.lfilter(b_r, a_r, RNG.standard_normal(n_amb)) * 0.22
    room_r = signal.lfilter(b_r, a_r, RNG.standard_normal(n_amb)) * 0.22
    for pos_s in [2.1, 5.8, 7.3, 11.4, 14.9, 18.2, 21.6, 23.8]:
        i0 = int(pos_s * SR)
        plen = int(0.025 * SR)
        pop = RNG.standard_normal(plen) * np.exp(-np.linspace(0, 9.0, plen))
        bp, ap = signal.butter(2, [1200 / (SR / 2), 4800 / (SR / 2)], btype="band")
        pop = signal.lfilter(bp, ap, pop) * 0.38
        pan = RNG.uniform(0.35, 0.65)
        if i0 + plen < n_amb:
            room_l[i0 : i0 + plen] += pop * (1 - pan)
            room_r[i0 : i0 + plen] += pop * pan
    amb_indoor = make_seamless_loop(np.stack([room_l, room_r], axis=1) * 0.65, xfade_sec=xf_amb)

    # 6. SFX: wooden dice roll
    n_dice = int(0.68 * SR)
    dice = np.zeros(n_dice, dtype=np.float64)
    for hit_s, freq, gain in [(0.02, 740, 0.55), (0.09, 610, 0.45), (0.17, 830, 0.38), (0.27, 680, 0.32), (0.39, 540, 0.28), (0.49, 510, 0.16)]:
        i0 = int(hit_s * SR)
        hl = int(0.055 * SR)
        th = np.arange(hl) / SR
        click = (np.sin(2 * np.pi * freq * th) * 0.55 + np.sin(2 * np.pi * freq * 1.62 * th) * 0.25 + RNG.standard_normal(hl) * 0.35)
        click *= np.exp(-th * 68.0) * gain
        dice[i0 : min(n_dice, i0 + hl)] += click[: max(0, min(hl, n_dice - i0))]
    sfx_dice = apply_stereo_hall_reverb(dice, wet=0.18).astype(np.float32)

    # 7. SFX: check pass (warm antique jade chime)
    n_pass = int(1.05 * SR)
    t_p = np.arange(n_pass) / SR
    chime = (
        np.sin(2 * np.pi * 587.33 * t_p) * np.exp(-t_p * 3.8) * 0.42
        + np.sin(2 * np.pi * 1174.66 * t_p) * np.exp(-t_p * 6.5) * 0.14
    )
    i2 = int(0.11 * SR)
    t2 = np.arange(n_pass - i2) / SR
    chime[i2:] += (
        np.sin(2 * np.pi * 880.0 * t2) * np.exp(-t2 * 3.4) * 0.40
        + np.sin(2 * np.pi * 1760.0 * t2) * np.exp(-t2 * 6.0) * 0.12
    )
    chime[: int(0.008 * SR)] *= np.linspace(0, 1, int(0.008 * SR))
    sfx_pass = apply_stereo_hall_reverb(chime, wet=0.28).astype(np.float32)

    # 8. SFX: check fail (muted wooden block knock)
    n_fail = int(0.55 * SR)
    t_f = np.arange(n_fail) / SR
    knock = (np.sin(2 * np.pi * 246.94 * t_f) * 0.55 + np.sin(2 * np.pi * 196.0 * t_f) * 0.35) * np.exp(-t_f * 9.5)
    knock[: int(0.006 * SR)] *= np.linspace(0, 1, int(0.006 * SR))
    sfx_fail = apply_stereo_hall_reverb(knock, wet=0.20).astype(np.float32)

    # 9. SFX: CG unveil (silk scroll unroll + luminous pentatonic arpeggio)
    n_cg = int(1.85 * SR)
    cg = np.zeros(n_cg, dtype=np.float64)
    # Soft silk sweep
    t_sw = np.arange(int(0.45 * SR)) / SR
    b_sw, a_sw = signal.butter(2, [900 / (SR / 2), 3400 / (SR / 2)], btype="band")
    sweep = signal.lfilter(b_sw, a_sw, RNG.standard_normal(len(t_sw))) * np.sin(np.pi * t_sw / 0.45) * 0.16
    cg[: len(sweep)] += sweep
    for offset_s, f in [(0.05, D4), (0.17, A4), (0.31, D5), (0.48, Fs5)]:
        i0 = int(offset_s * SR)
        pl = karplus_guqin(f, 1.35, amp=0.22, brightness=0.65, harmonic=True)
        i1 = min(n_cg, i0 + len(pl))
        cg[i0:i1] += pl[: i1 - i0]
    sfx_cg = apply_stereo_hall_reverb(cg, wet=0.40).astype(np.float32)

    # 10. SFX: scene shift (soft xuan paper turn)
    n_sc = int(0.48 * SR)
    t_sc = np.arange(n_sc) / SR
    b_sc, a_sc = signal.butter(2, [700 / (SR / 2), 2800 / (SR / 2)], btype="band")
    paper = signal.lfilter(b_sc, a_sc, RNG.standard_normal(n_sc)) * (np.sin(np.pi * t_sc / 0.48) ** 1.6) * 0.24
    sfx_scene = apply_stereo_hall_reverb(paper, wet=0.14).astype(np.float32)

    tracks = [
        ("bgm_winter_snow", "bgm", "早春静雪", bgm_winter),
        ("bgm_courtyard_whisper", "bgm", "偏院低语", bgm_courtyard),
        ("bgm_spring_thaw", "bgm", "融冰南归", bgm_spring),
        ("amb_winter_wind", "ambience", "寒风轻雪", amb_wind),
        ("amb_indoor_hearth", "ambience", "炭炉静夜", amb_indoor),
        ("sfx_dice_roll", "sfx", "骨筹掷骰", sfx_dice),
        ("sfx_check_pass", "sfx", "玉磬清鸣", sfx_pass),
        ("sfx_check_fail", "sfx", "木铎轻叩", sfx_fail),
        ("sfx_cg_unveil", "sfx", "展卷清音", sfx_cg),
        ("sfx_scene_shift", "sfx", "翻卷移景", sfx_scene),
    ]
    entries = {}
    for asset_id, kind, label, data in tracks:
        dst = AUDIO_DIR / f"{asset_id}.ogg"
        buf = io.BytesIO()
        with sf.SoundFile(buf, mode="w", samplerate=SR, channels=2, format="OGG", subtype="VORBIS") as writer:
            chunk = 4096
            for offset in range(0, len(data), chunk):
                writer.write(data[offset : offset + chunk])
        dst.write_bytes(buf.getvalue())
        kb = dst.stat().st_size / 1024
        print(f"  [AUDIO] {asset_id}.ogg ({len(data)/SR:.1f}s, {kb:.1f} KB)")
        entries[asset_id] = {
            "asset_id": asset_id,
            "kind": kind,
            "url": f"./media/v0.1/audio/{asset_id}.ogg",
            "title": label,
            "is_temporary_demo": False,
            "version": "v0.5.0",
        }
    return entries


def main():
    print("=== 1. Staging 8 new 1920x1080 WebP backgrounds ===")
    bg_entries = stage_backgrounds()
    print("=== 2. Synthesizing 10 antique Ogg Vorbis audio tracks ===")
    audio_entries = generate_audio_pack()

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    manifest["manifest_version"] = "0.5.0"
    manifest["story_version"] = "v20.0"
    manifest["assets"].update(bg_entries)
    manifest["assets"].update(audio_entries)
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Updated {MANIFEST_PATH} with {len(bg_entries)} backgrounds + {len(audio_entries)} audio tracks.")


if __name__ == "__main__":
    main()
