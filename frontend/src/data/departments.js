/**
 * Railway Department Data
 * Contains department specs for Engineering, S&T, and TRD
 */
export const departments = [
  {
    id: "engineering",
    code: "ENG",
    name: "Engineering",
    fullTitle: "Civil & Track Engineering",
    iconName: "Wrench",
    description:
      "Track maintenance, deep screening, rail replacement & structural integrity.",
    badge: "Track & Infra",
    color: "from-[#3B82F6] to-[#2563EB]",
    accentHex: "#3B82F6",
    path: "/engineering", // Added path
  },
  {
    id: "st",
    code: "S&T",
    name: "S&T",
    fullTitle: "Signal & Telecommunication",
    iconName: "Radio",
    description:
      "Electronic interlocking, automatic block signaling & optic fiber network.",
    badge: "Signals & Telecom",
    color: "from-[#38BDF8] to-[#3B82F6]",
    accentHex: "#38BDF8",
    path: "/st", // Added path
  },
  {
    id: "trd",
    code: "TRD",
    name: "TRD",
    fullTitle: "Traction Distribution",
    iconName: "Zap",
    description:
      "Overhead Equipment (OHE), traction substations & high voltage power.",
    badge: "Power & OHE",
    color: "from-[#1E3A8A] to-[#0F172A]",
    accentHex: "#1E3A8A",
    path: "/trd", // Added path
  },
];
