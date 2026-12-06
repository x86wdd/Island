import { createRoot } from "react-dom/client";
import Island from "./Island";
import Settings from "./Settings";
import "./App.css";

const isSettings = location.hash === "#settings";
if (isSettings) document.documentElement.classList.add("settings-mode");

createRoot(document.getElementById("root")).render(isSettings ? <Settings /> : <Island />);
