import React from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import LoginPage from "./pages/LoginPage";
import TRDPage from "./pages/TRDPage";
import STPage from "./pages/STPage";
import EngineeringPage from "./pages/EngineeringPage";

function App() {
  return (
    <Router>
      <div className="min-h-screen bg-[#FFF8EE]">
        <Routes>
          <Route path="/" element={<LoginPage />} />
          <Route path="/trd" element={<TRDPage />} />
          <Route path="/st" element={<STPage />} />

          {/* Engineering Department Portal */}
          <Route path="/engineering" element={<EngineeringPage />} />
        </Routes>
      </div>
    </Router>
  );
}

export default App;
