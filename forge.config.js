const path = require("path");
const { FusesPlugin } = require("@electron-forge/plugin-fuses");
const { FuseV1Options, FuseVersion } = require("@electron/fuses");

module.exports = {
  packagerConfig: {
    asar: true,
    executableName: "island",
    icon: "src/assets/icons/icon",
    // Copiés à côté de l'appli (hors archive asar) pour que PowerShell et le tray y accèdent
    extraResource: [
      path.join(__dirname, "src/assets/icons/icon.png"),
      path.join(__dirname, "src/helper/helper.ps1"),
    ],
  },
  makers: [{ name: "@electron-forge/maker-zip", platforms: ["win32"] }],
  plugins: [
    {
      name: "@electron-forge/plugin-vite",
      config: {
        build: [
          { entry: "src/main.js", config: "vite.main.config.mjs", target: "main" },
          { entry: "src/preload.js", config: "vite.preload.config.mjs", target: "preload" },
        ],
        renderer: [{ name: "main_window", config: "vite.renderer.config.mjs" }],
      },
    },
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};
