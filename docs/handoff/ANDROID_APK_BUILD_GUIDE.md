# 《哀鸿 · 雪落无声》Android 独立 APK 打包指引（Local-First v0.2）

本项目移动端采用 **Capacitor Android 独立客户端** 架构：无需自建服务器，玩家安装 APK 后在「小笺」页填入自己的大模型 API 即可在本机离线读写 SQLite 存档并直连推理。

当前开发机尚未安装 JDK 17 与 Android SDK，前端侧已经提前完成全部原生适配代码：

- 移动三态书卷壳层：`frontend/src/shell/MobileShell.tsx`（全屏戏台 + `赏画 / 图文 / 纯读` 三态抽屉 + 软键盘避让 + Android 返回键处理）
- Android 平台原生引擎宿主 4 端口：`frontend/src/platform/androidNativeHost.ts`
  - `createCapacitorSqliteDriver`（基于 `@capacitor-community/sqlite` 的串行 `BEGIN IMMEDIATE` 事务驱动）
  - `createCapacitorHttpTransport`（基于 `CapacitorHttp` 的免 CORS 直连推理传输）
  - `createAndroidSecretStore`（Android Keystore / App-Private Preferences 密钥隔离）
  - `createAndroidStorySourceLoader`（读取 APK 私有只读故事资源）
- 只读原稿资产拷贝脚本：`frontend/scripts/stage-android-story.mjs`（不改动 `哀鸿·雪落无声_v19.0/`）
- Capacitor 配置文件：`frontend/capacitor.config.ts`

---

## 方式 A：在本机安装 JDK 17 + Android Studio 后打包

### 1. 准备编译环境
1. 安装 **JDK 17**（例如 Eclipse Temurin 17）并配置 `JAVA_HOME`。
2. 安装 **Android Studio**（勾选 Android SDK Platform 34/35 与 Command-line Tools），配置 `ANDROID_HOME`。

### 2. 安装 Capacitor Android 原生插件并初始化工程
在 `frontend/` 目录下执行：

```powershell
npm.cmd install @capacitor/cli @capacitor/android @capacitor/app @capacitor/keyboard @capacitor/status-bar @capacitor/preferences @capacitor-community/sqlite
npx cap add android
```

### 3. 构建 Web 资源、同步原稿并生成 APK
```powershell
npm.cmd run build:icon
npm.cmd run build
npm.cmd run build:engine:android
Copy-Item .\dist-android\android-engine.mjs .\dist\android-engine.mjs -Force
node ./scripts/stage-android-story.mjs
npx cap sync android
cd android
.\gradlew.bat assembleDebug
```

调试包输出位置：
`frontend/android/app/build/outputs/apk/debug/app-debug.apk`

如需正式签名版，在 `android/app/build.gradle` 配置 `signingConfigs.release` 后运行：
```powershell
.\gradlew.bat assembleRelease
```

---

## 方式 B：用 GitHub Actions 云端自动打 APK（本机免装 Android Studio，已配好一键工作流）

仓库中已预置可直接触发的工作流文件：`.github/workflows/build-android-apk.yml`。

只需将仓库推送至 GitHub，打开仓库的 **Actions → Build Android APK → Run workflow**：
1. 云端 `ubuntu-latest`（自带 JDK 17 与 Android SDK）自动编译 `dist/` 与 WebView 版 `android-engine.mjs`；
2. 自动安装 Capacitor Android 插件、拷贝只读 `v19.0` 故事原稿并同步图标；
3. 自动执行 `./gradlew assembleDebug` 并在运行结束后提供 `xueluo-android-debug-apk` 产物下载，直接安装到手机即可离线运行。
