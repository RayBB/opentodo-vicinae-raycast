import { h } from "vue";
import DefaultTheme from "vitepress/theme";
import { withBase } from "vitepress";
import "./custom.css";

// The demo video sits right under the hero on the home page.
export default {
  extends: DefaultTheme,
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      "home-hero-after": () =>
        h("div", { class: "demo" }, [
          h("video", {
            src: withBase("/demo.mp4"),
            poster: withBase("/poster.jpg"),
            autoplay: true,
            muted: true,
            loop: true,
            playsinline: true,
            controls: true,
            preload: "metadata",
            "aria-label":
              "Demo: adding a task with Quick Add, then searching, labelling and reading tasks in My Tasks, then the project list",
          }),
        ]),
    }),
};
