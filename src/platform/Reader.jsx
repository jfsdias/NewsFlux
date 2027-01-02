import "@arco-design/web-react/es/_util/react-19-adapter"
import "./native"
import "@/arco-styles"
import ReactDOM from "react-dom/client"
import { RouterProvider } from "react-router/dom"

import "simplebar-react/dist/simplebar.min.css"
import "@/index.css"
import "@/shortcut-return"
import router from "@/routes"
import "@/theme.css"
import "@/liquid-glass.css"

ReactDOM.createRoot(/** @type {Element} */ (document.querySelector("#root"))).render(
  <RouterProvider router={router} />,
)
