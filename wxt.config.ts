import { defineConfig } from "wxt";

const icons = {
  16: "icons/icon-16.png",
  32: "icons/icon-32.png",
  48: "icons/icon-48.png",
};

export default defineConfig({
  modules: ["@wxt-dev/module-vue"],
  imports: false,
  manifest: {
    name: "GitHub PR Watcher",
    description: "Уведомляет о новых комментариях, апрувах и статусе CI в ваших pull request'ах.",
    key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA1/fd+nuoPDgQCeI/T7SRuLXM5U+igW5SD6CAAZiKihr8hB2DtjQk4noGRerEzf5/PYFxU7uqdmkF3ADLBDHbNT8d8qHFqlryU43V1hvbzg3DvOd2V8S9KhwRyXZNM+r1gN6M5TbMmiyEJj1fu0xrXR8AYWcRtlEuXPCdbDWc+Q8oqmFmrWAXxF0Cm3p/8ypTsWbxOLRHoPtgSs91nqTn4U4hQAU6fo4WKJND6WhUJTRG6+84ATnYib4kvnmU1EnDge79GNQZ7kp8eFOAZlavA83ENeg+znVCPyZ1UtsXY9cGI8VNXYksDKf3GTdWZIpNfSjiU8H0H3Jc5stqlegRoQIDAQAB",
    permissions: ["storage", "alarms", "notifications"],
    host_permissions: ["https://api.github.com/*"],
    action: {
      default_title: "GitHub PR Watcher",
      default_icon: icons,
    },
    icons: { ...icons, 128: "icons/icon-128.png" },
  },
});
