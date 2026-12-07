// Arco styles used only inside the lazily loaded settings chunk. Keeping them here (instead of
// src/arco-styles.js) keeps them out of the render-blocking entry CSS. Imported first by
// SettingsTabs so the component CSS that follows still overrides these defaults.
import "@arco-design/web-react/es/InputNumber/style/css"
import "@arco-design/web-react/es/Slider/style/css"
import "@arco-design/web-react/es/Table/style/css"
import "@arco-design/web-react/es/Tabs/style/css"
