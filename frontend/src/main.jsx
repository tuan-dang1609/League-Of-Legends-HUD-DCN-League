import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import "./App.css";
import App from "./App";
const rootElement = document.getElementById("root");
if (rootElement) {
  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <BrowserRouter>
      <Routes>
        {/* Routes CÓ Navbar + Footer */}
        <Route
          path="*"
          element={
            <>
              <Routes>
                <Route path="/" element={<App />} />
              </Routes>
            </>
          }
        />
      </Routes>
    </BrowserRouter>
  );
} else {
  console.error(
    "Root element not found. Make sure there is an element with id='root' in your HTML."
  );
}
