import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import App from "./App.tsx"
import { ThemeProvider } from "@/components/theme-provider.tsx"
import { InspectorRoot } from "./inspector/index.tsx"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
      {import.meta.env.DEV && <InspectorRoot />}
    </ThemeProvider>
  </StrictMode>
)
