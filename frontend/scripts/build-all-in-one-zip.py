import json
import os
import zipfile
from pathlib import Path

WORKSPACE = Path(__file__).resolve().parents[2]
FRONTEND = WORKSPACE / "frontend"
APP_VERSION = json.loads((FRONTEND / "package.json").read_text(encoding="utf-8")).get("version", "0.6.0")
OUT_ZIP = WORKSPACE / f"雪落无声_v{APP_VERSION}_完整发布与源码包.zip"

README_TEXT = f"""《哀鸿 · 雪落无声》v{APP_VERSION} 完整发布与源码包
==================================================

本压缩包包含 v{APP_VERSION} 的 Windows 与 Android 产物及项目源码。第 20 轮实跑修复、五处文风微调、Prompt 前缀缓存、新冬装差分与诊断日志导出见 CHANGELOG.md。

目录结构说明
--------------------------------------------------
1. 01_PC桌面版_双击即玩/
   - 雪落无声_{APP_VERSION}_绿色便携版.exe（单文件独立运行，无需安装 Node/Python）
   - 内含 v20.0 本地引擎、15 张林翩翩冬日盛装差分、11 张背景、10 轨 OGG。四条内置体验线路为 GLM-4.7、MiniMax-M4、Claude Opus 5 和 Gemini 3.1 Pro。
   - 注意：本 exe 内含个人内置模型配置，仅限自用或发给信任的朋友，请勿公开上传网盘。

2. 02_安卓端_直接安装APK/
   - 雪落无声_{APP_VERSION}_Android_release.apk（永久正式 Release 签名 `CN=XueLuoWuSheng`，推荐新装及从 v0.5.0 Release 直接覆盖升级！）
   - 雪落无声_{APP_VERSION}_Android_debug.apk（Debug 签名，用于老 Debug 玩家无缝覆盖升级并保留本地存档！）
   - 支持原生 SAF 系统文件保存与分享（存档、小说、画卷与诊断日志），可切换与 Windows 版相同的四条体验线路。
   - 另附 android-engine.mjs 与安卓构建文档供日后二次编译使用。
   - 注意：两份 apk 同样含个人内置模型配置，仅限自用或发给信任的朋友，请勿公开上传网盘。

3. 03_完整项目源码与原稿/
   - 100% 干净零密钥的完整项目仓库（含 packages/、frontend/、tests/、scripts/、docs/、
     哀鸿·雪落无声_v20.0/、PRODUCT.md、DESIGN.md、AGENTS.md、README.md、CHANGELOG.md 等）。
   - 已自动排除：node_modules/、frontend/release/、frontend/.local-data/（个人测试存档）、
     frontend/.android-release/（正式签名私钥库）、frontend/.env.builtin.local（明文密钥）、
     builtin-model.local.json、.github/、.codex-attachments/ 和构建副产物。
"""

SOURCE_TOP_FILES = [
    ".gitignore",
    "00_总任务书与使用说明.md",
    "AGENTS.md",
    "CHANGELOG.md",
    "DESIGN.md",
    "PRODUCT.md",
    "README.md",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "雪落无声_开发任务书_完整版_v1.0.md",
]

SOURCE_TOP_DIRS = [
    "docs",
    "packages",
    "scripts",
    "tests",
    "哀鸿·雪落无声_v20.0",
    "frontend",
]

FRONTEND_EXCLUDED_DIRS = {
    "node_modules",
    "release",
    ".local-data",
    ".android-release",
    "android",
    "dist",
    "dist-android",
    "dist-electron",
    ".vite",
}

SOURCE_EXCLUDED_DIRS = {"node_modules", ".git", ".github", "__pycache__", ".android-release", ".codex-attachments"}
SOURCE_EXCLUDED_FILES = {
    ".env.builtin.local",
    "builtin-model.local.json",
    "keystore.properties",
}


def is_excluded_file(fname: str) -> bool:
    return fname.lower() in SOURCE_EXCLUDED_FILES or fname.lower().endswith((".jks", ".keystore", ".exe", ".apk", ".zip"))


def add_file(zf: zipfile.ZipFile, src: Path, arcname: str, compress_type=zipfile.ZIP_DEFLATED):
    zf.write(src, arcname, compress_type=compress_type)


def add_dir_filtered(zf: zipfile.ZipFile, src_dir: Path, arc_prefix: str, is_frontend: bool = False):
    count = 0
    for root, dirs, files in os.walk(src_dir):
        rel_root = Path(root).relative_to(src_dir)
        pruned = []
        for d in dirs:
            if d.lower() in SOURCE_EXCLUDED_DIRS:
                continue
            if is_frontend and (d in FRONTEND_EXCLUDED_DIRS):
                continue
            pruned.append(d)
        dirs[:] = sorted(pruned)

        for fname in sorted(files):
            if is_excluded_file(fname):
                continue
            full_path = Path(root) / fname
            rel_path = (rel_root / fname).as_posix() if str(rel_root) != "." else fname
            add_file(zf, full_path, f"{arc_prefix}/{rel_path}")
            count += 1
    return count


def main():
    if OUT_ZIP.exists():
        OUT_ZIP.unlink()

    portable_exe = FRONTEND / "release" / f"雪落无声_{APP_VERSION}_绿色便携版.exe"
    android_release_apk = FRONTEND / "release" / f"雪落无声_{APP_VERSION}_Android_release.apk"
    android_debug_apk = FRONTEND / "release" / f"雪落无声_{APP_VERSION}_Android_debug.apk"
    android_engine = FRONTEND / "dist-android" / "android-engine.mjs"
    dist_dir = FRONTEND / "dist"
    icon_png = FRONTEND / "electron" / "icon.png"

    assert portable_exe.exists(), f"Missing {portable_exe}"
    assert android_release_apk.exists(), f"Missing {android_release_apk}"
    assert android_debug_apk.exists(), f"Missing {android_debug_apk}"
    assert android_engine.exists(), f"Missing {android_engine}"
    assert dist_dir.exists(), f"Missing {dist_dir}"

    stats = {"pc": 0, "android": 0, "source": 0}

    with zipfile.ZipFile(OUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        zf.writestr("README_压缩包说明.txt", README_TEXT.encode("utf-8"))

        # 1. PC Desktop Portable EXE
        add_file(zf, portable_exe, f"01_PC桌面版_双击即玩/{portable_exe.name}", compress_type=zipfile.ZIP_STORED)
        stats["pc"] += 1

        # 2. Android Installable APKs (Release + Debug) + Engine & Guides
        add_file(zf, android_release_apk, f"02_安卓端_直接安装APK/{android_release_apk.name}", compress_type=zipfile.ZIP_STORED)
        add_file(zf, android_debug_apk, f"02_安卓端_直接安装APK/{android_debug_apk.name}", compress_type=zipfile.ZIP_STORED)
        add_file(zf, android_engine, "02_安卓端_直接安装APK/android-engine.mjs")
        stats["android"] += 3

        for guide in ["ANDROID_APK_BUILD_GUIDE.md", "BUILD_AND_RELEASE_GUIDE.md"]:
            gp = WORKSPACE / "docs" / "handoff" / guide
            if gp.exists():
                add_file(zf, gp, f"02_安卓端_直接安装APK/{guide}")
                stats["android"] += 1

        if icon_png.exists():
            add_file(zf, icon_png, "02_安卓端_直接安装APK/android-launcher-icon-512.png")
            stats["android"] += 1

        # 3. Clean full project source & original manuscript (ZERO personal saves / ZERO plaintext secrets / ZERO keystores)
        for fname in SOURCE_TOP_FILES:
            fp = WORKSPACE / fname
            if fp.exists():
                add_file(zf, fp, f"03_完整项目源码与原稿/{fname}")
                stats["source"] += 1

        for dname in SOURCE_TOP_DIRS:
            dp = WORKSPACE / dname
            if dp.exists():
                stats["source"] += add_dir_filtered(
                    zf, dp, f"03_完整项目源码与原稿/{dname}", is_frontend=(dname == "frontend")
                )

    with zipfile.ZipFile(OUT_ZIP, "r") as zf:
        bad = zf.testzip()
        assert bad is None, f"Corrupt entry in zip: {bad}"
        names = zf.namelist()
        leaks = []
        for name in names:
            parts = name.lower().split("/")
            if SOURCE_EXCLUDED_DIRS.intersection(parts[:-1]) or parts[-1] in SOURCE_EXCLUDED_FILES:
                leaks.append(name)
            elif parts[0] == "03_完整项目源码与原稿" and (
                is_excluded_file(parts[-1]) or (parts[1] == "frontend" and FRONTEND_EXCLUDED_DIRS.intersection(parts[2:-1]))
            ):
                leaks.append(name)
        assert not leaks, f"Hygiene leak in zip: {leaks}"

    size_mb = OUT_ZIP.stat().st_size / (1024 * 1024)
    print(f"CREATED: {OUT_ZIP}")
    print(f"SIZE: {size_mb:.2f} MB ({OUT_ZIP.stat().st_size} bytes)")
    print(f"ENTRIES: total={len(names)} (pc={stats['pc']}, android={stats['android']}, source={stats['source']})")
    print("INTEGRITY_TESTZIP: OK (0 corrupt files, 0 leaks in 03_完整项目源码与原稿/)")


if __name__ == "__main__":
    main()
