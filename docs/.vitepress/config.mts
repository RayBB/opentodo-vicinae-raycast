import { defineConfig } from "vitepress";

const site = "https://raybb.github.io/opentodo-vicinae-raycast/";
const title = "OpenTodo for Vicinae and Raycast";
const description =
  "Add OpenTodo tasks in plain language, see what's due and complete tasks from Vicinae or Raycast. An open-source launcher extension for the self-hosted task manager.";

export default defineConfig({
  title: "OpenTodo for Vicinae and Raycast",
  titleTemplate: ":title · OpenTodo launcher extension",
  description,
  base: "/opentodo-vicinae-raycast/",
  lang: "en",
  cleanUrls: true,
  lastUpdated: true,
  sitemap: { hostname: site },
  head: [
    ["link", { rel: "icon", type: "image/png", href: "/opentodo-vicinae-raycast/icon.png" }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:title", content: title }],
    ["meta", { property: "og:description", content: description }],
    ["meta", { property: "og:url", content: site }],
    ["meta", { property: "og:image", content: `${site}og.jpg` }],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
  ],
  themeConfig: {
    logo: "/icon.png",
    siteTitle: "OpenTodo for launchers",
    nav: [
      { text: "Guide", link: "/guide" },
      { text: "OpenTodo", link: "https://github.com/OpenTodoApp/OpenTodo" },
    ],
    socialLinks: [{ icon: "github", link: "https://github.com/RayBB/opentodo-vicinae-raycast" }],
    outline: { level: [2, 3], label: "On this page" },
    editLink: {
      pattern: "https://github.com/RayBB/opentodo-vicinae-raycast/edit/main/docs/:path",
      text: "Edit this page on GitHub",
    },
    footer: {
      message: "MIT licensed. Unofficial: not made by or affiliated with the OpenTodo project.",
    },
  },
});
