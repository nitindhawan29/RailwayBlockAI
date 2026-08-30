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
    color: "from-[#F97316] to-[#EA580C]",
    accentHex: "#F97316",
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
    color: "from-[#F4B942] to-[#F97316]",
    accentHex: "#F4B942",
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
    color: "from-[#6B3418] to-[#3B1F16]",
    accentHex: "#6B3418",
    path: "/trd", // Added path
  },
];
