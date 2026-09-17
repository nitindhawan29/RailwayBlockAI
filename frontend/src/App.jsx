import React from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import LoginPage from "./pages/LoginPage";
import TRDPage from "./pages/TRDPage";
import STPage from "./pages/STPage";
import EngineeringPage from "./pages/EngineeringPage";
import DashboardPage from "./pages/DashboardPage";

function App() {
  return (
    <Router>
      <div className="min-h-screen bg-[#F0F9FF]">
        <Routes>
          <Route path="/" element={<LoginPage />} />
          <Route path="/trd" element={<TRDPage />} />
          <Route path="/st" element={<STPage />} />

          {/* Engineering Department Portal */}
          <Route path="/engineering" element={<EngineeringPage />} />
          <Route path="/dashboard" element={<DashboardPage />} />
        </Routes>
      </div>
    </Router>
  );
}

export default App;
