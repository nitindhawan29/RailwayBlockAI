# RailwayBlockAI: Comprehensive Technical Architecture & Implementation Guide

> [!NOTE]
> **Authoritative Technical Document:** This document provides the complete, factual record of the **RailwayBlockAI** project architecture, actual codebase, folder hierarchy, and development progression. It accurately details the journey from initial Google Stitch AI design concepts through React + Vite frontend implementation, documents the temporary frontend-only demo authentication system, reconstructs the complete Git history, and outlines the planned backend, database, and AI optimization architecture.

---

## 1. Executive Summary & Problem Domain

**RailwayBlockAI** is an intelligent corridor block planning and maintenance scheduling platform designed for Indian Railways operations (developed in the context of Smart India Hackathon - SIH).

### The Railway Operational Problem
Maintenance block planning across busy rail corridors requires coordinating three independent operational branches:
1. **Civil & Track Engineering (ENG):** Heavy track machine operations (tamping, ballast cleaning, rail grinding), manual track renewals, and bridge inspections.
2. **Traction Distribution (TRD):** 25kV AC Overhead Equipment (OHE) line maintenance, high-voltage isolation power blocks, and tower wagon movements.
3. **Signal & Telecommunication (S&T):** Electronic interlocking maintenance, point machine overhauls, track circuit testing, and automatic signaling systems.

In current manual operations, maintenance blocks are requested via disparate departmental memos and siloed tracking tools. This leads to:
- Frequent scheduling collisions and conflicting corridor block requests.
- Excessive train detention, severe punctuality losses, and corridor throughput drops.
- Underutilized maintenance windows where crews or heavy machines sit idle due to uncoordinated power or signal cutoffs.

### The RailwayBlockAI Solution
RailwayBlockAI unifies departmental requests into a standardized, intelligent interface. The system captures structured maintenance requisitions, enforces department-specific operational prerequisites (e.g., power isolation blocks, tower wagons, machine blocks, interlocking disconnections), validates section boundaries, and provides an **Operations Intelligence Dashboard** for corridor-level availability scoring and conflict identification.

---

## 2. Development Workflow: From Concept to Implementation

The project evolved through a deliberate, phased development workflow:

```
STAGE 1: Problem Definition & Data Formulation
    │ (SIH Railway Maintenance Requirements & Synthetic Domain Datasets)
    ▼
STAGE 2: Google Stitch AI Visual Prototyping
    │ (Layout foundation, color system, typography, glassmorphism)
    ▼
STAGE 3: React + Vite Frontend Implementation
    │ (ChatGPT assisted conversion into responsive JSX component tree)
    ▼
STAGE 4: Componentization & UI Standardization
    │ (shadcn/ui primitives, layout wrappers, shared domain components)
    ▼
STAGE 5: Departmental Maintenance Portals
    │ (Engineering, TRD, and S&T requisition portals)
    ▼
STAGE 6: Temporary Frontend Demo Authentication
    │ (Department cards, DEMO_ACCOUNTS, mismatch validation, direct routing)
    ▼
STAGE 7: Operations Intelligence Dashboard
    │ (Corridor score, conflict badges, degradation monitors)
    ▼
STAGE 8: Planned Backend, Database & AI Integration
      (Express.js API, Prisma ORM/PostgreSQL, Google OR-Tools CP-SAT)
```

---

### Stage 1 — Data & Project Concept (SIH Domain Requirements)
- **Domain Framing:** Framed around Indian Railways section maintenance procedures, block grant protocols, and multi-departmental dependencies.
- **Synthetic Data Generation (Branch: `origin/data`):** Prior to real railway production data access, Jupyter notebooks (`datagenrate.ipynb`, `datatest.ipynb`) were created to generate realistic synthetic CSV datasets representing stations, sections, trains, resources, historical blocks, TDMS (Traction Distribution Management System), TMS (Track Management System), and SMMS (Signal Maintenance Management System).

### Stage 2 — Stitch AI (Visual Foundation & Design System)
- **Tool Used:** **Google Stitch AI** was utilized for initial UI/visual design and layout prototyping.
- **What Stitch AI Provided:**
  - Distinctive warm railway color harmony: Deep Brown (`#3B1F16`), Railway Brown (`#6B3418`), Safety Orange (`#F97316`), Deep Orange (`#EA580C`), Golden Yellow (`#F4B942`), and Warm Cream (`#FFF8EE`).
  - Dark utility tokens (`primary-container: #4d2626`, `secondary-container: #fc820c`).
  - Glassmorphic panels (`.railway-glass`) with ambient and elevated shadow profiles (`.shadow-ambient`, `.shadow-elevated`).
  - Custom railway background SVG grid patterns (`.bg-railway-pattern`, `.bg-grid-pattern`).
  - Typography pairings: `Plus Jakarta Sans` for brand headers, `Inter` for interfaces, and `JetBrains Mono` for telemetry codes.
- **Important Distinction:** Stitch AI acted strictly as a **design/prototyping foundation**. It produced design aesthetics, CSS patterns, and static layout inspirations—not a functioning, stateful software application.

### Stage 3 — React + Vite Implementation (ChatGPT Assisted)
- **Tooling:** React 18, Vite 5, Tailwind CSS 3, React Router v7.
- **AI Assisted Engineering:** **ChatGPT** was used collaboratively to translate Stitch visual outputs into modular, responsive React JSX components, setting up state machines, controlled form bindings, and client-side routing.
- **Initial Delivery:** Established the first working Single Page Application (SPA) with `LoginPage.jsx`, `EngineeringPage.jsx`, `TRDPage.jsx`, and `STPage.jsx`.

### Stage 4 — Componentization & UI Standardization
- **Commit `74ec995`:** Refactored raw HTML controls and custom CSS toggles into a strict 4-tier architectural hierarchy:
  1. `src/components/ui/`: Radix-based shadcn primitives (`Button`, `Input`, `Select`, `Switch`, `Badge`, `Alert`, `Avatar`, `Card`, `Progress`, `Tooltip`, `Textarea`).
  2. `src/components/auth/`: Isolated authentication modules (`DepartmentCard`, `PasswordInput`, `LoginForm`).
  3. `src/components/layout/`: Global layout shell (`SideBarLayout`, `Sidebar`, `Header`).
  4. `src/components/shared/`: Reusable domain components (`SeveritySelector`, `MaintenanceSummary`, `ProcessingPipeline`, `WorkflowStepper`).

### Stage 5 — Departmental Maintenance Portals
- Dedicated, domain-specific requisition screens configured for the operational requirements of each railway branch:
  - **Civil & Track Engineering (`/engineering`):** Track tamping, deep screening, ballast cleaning, rail grinding, defect severity selection, machine requirement switches, and animated 5-step validation steppers.
  - **Traction Distribution (`/trd`):** OHE adjustments, insulator replacements, contact wire splicing, power isolation block requisitions, and tower wagon requirements.
  - **Signal & Telecommunication (`/st`):** Point machines, track circuits, level crossing inspections, and interlocking disconnection toggles.

### Stage 6 — Temporary Frontend Demo Authentication
- Implemented specifically for UI demonstration, stakeholder walkthroughs, and hackathon judging without backend dependencies.
- Created `DEMO_ACCOUNTS` supporting Engineering, TRD, and S&T demo accounts.
- Enforced strict department-card-to-credential matching to demonstrate role-based access control entirely in the frontend.

### Stage 7 — Operations Intelligence Dashboard
- Added `DashboardPage.jsx` (`/dashboard`).
- Visualizes macro network health:
  - 4 KPI telemetry cards (High Priority Tasks, Assets at Risk, Resource Availability, Average Block Window).
  - Corridor Availability Score gauge (`52.7 SCORE` for NDLS $\rightarrow$ NZM route).
  - AI Integrated Railway Planner with conflict badges (`STATUS: INFEASIBLE`, `TDMS_08539`).
  - Asset degradation indicators and predictive AI maintenance recommendations.

### Stage 8 — Planned Backend, Database & AI Integration
- Branch `origin/backend` hosts the Express.js and Prisma 7 foundation.
- Target architecture connects the frontend API client (`src/services/api.js`) to live Node.js microservices, a PostgreSQL database, and a Google OR-Tools CP-SAT optimization backend.

---

## 3. Current Repository & Folder Architecture

### Repository-Level Directory Tree

```text
RailwayBlockAI/ (Repository Root)
├── .git/                           # Git repository metadata and branch refs
├── IMPLEMENTATION.md               # [THIS FILE] Authoritative System Architecture & Guide
├── README.md                       # Project introduction
│
└── frontend/                       # React 18 + Vite Frontend Application
    ├── dist/                       # Vite production build distribution output
    ├── node_modules/               # Installed npm packages
    ├── public/                     # Static browser assets
    │
    ├── src/                        # Frontend Source Code
    │   ├── components/             # Reusable UI & Domain Components
    │   │   ├── auth/               # Authentication & login components
    │   │   │   ├── DepartmentCard.jsx   # Selectable department card with active styles
    │   │   │   ├── LoginForm.jsx        # Login form with demo authentication & validation
    │   │   │   └── PasswordInput.jsx    # Password input with show/hide toggle
    │   │   │
    │   │   ├── layout/             # Application shell layout
    │   │   │   ├── Header.jsx           # Top navigation bar (search, alerts, avatar)
    │   │   │   ├── Sidebar.jsx          # Brand navigation sidebar
    │   │   │   └── SideBarLayout.jsx    # Layout shell container wrapper
    │   │   │
    │   │   ├── shared/             # Reusable domain-specific components
    │   │   │   ├── MaintenanceSummary.jsx  # Dynamic requisition preview side card
    │   │   │   ├── ProcessingPipeline.jsx  # Vertical AI flow timeline widget
    │   │   │   ├── SeveritySelector.jsx    # Defect severity button selector group
    │   │   │   └── WorkflowStepper.jsx     # 5-step animated process stepper
    │   │   │
    │   │   └── ui/                 # shadcn/ui generic primitives
    │   │       ├── alert.jsx            # Alert feedback banners
    │   │       ├── avatar.jsx           # User profile avatar & initials fallback
    │   │       ├── badge.jsx            # Status badges & pill tags
    │   │       ├── button.jsx           # CVA button component
    │   │       ├── card.jsx             # Card container primitives
    │   │       ├── checkbox.jsx         # Radix-based checkbox
    │   │       ├── input.jsx            # Styled text input
    │   │       ├── label.jsx            # Accessible form label
    │   │       ├── progress.jsx         # Progress bar indicator
    │   │       ├── select.jsx           # Dropdown selection menu
    │   │       ├── separator.jsx        # Visual horizontal/vertical rule
    │   │       ├── switch.jsx           # Radix-based toggle switch
    │   │       ├── textarea.jsx         # Multiline text input
    │   │       └── tooltip.jsx          # Accessible hover tooltip
    │   │
    │   ├── data/                   # Client-side mock data & credentials
    │   │   ├── credentials.js      # DEMO_ACCOUNTS store for temporary login
    │   │   └── departments.js      # Department metadata, IDs, codes, and routes
    │   │
    │   ├── lib/                    # Shared helper libraries
    │   │   └── utils.js            # Tailwind clsx + twMerge utility (`cn`)
    │   │
    │   ├── pages/                  # Page-level view components
    │   │   ├── DashboardPage.jsx   # Operations Intelligence Dashboard
    │   │   ├── EngineeringPage.jsx # Civil & Track Engineering requisition portal
    │   │   ├── LoginPage.jsx       # Split-screen login view
    │   │   ├── STPage.jsx          # Signal & Telecommunication portal
    │   │   └── TRDPage.jsx         # Traction Distribution portal
    │   │
    │   ├── services/               # API service integration layer
    │   │   └── api.js              # Axios instance (stubbed for future backend)
    │   │
    │   ├── App.jsx                 # Top-level React Router routes
    │   ├── index.css               # Tailwind directives, CSS patterns, scrollbars
    │   └── main.jsx                # React DOM entry point
    │
    ├── components.json             # shadcn/ui configuration metadata
    ├── index.html                  # Single Page Application HTML root
    ├── package.json                # Project dependencies & npm scripts
    ├── package-lock.json           # Locked dependency tree
    ├── postcss.config.js           # PostCSS configuration for Tailwind
    ├── tailwind.config.js          # Tailwind theme tokens & Stitch AI colors
    └── vite.config.js              # Vite configuration with `@` alias
```

### Complete Git Remote Branch Topology

```text
origin/
├── main          # Initial repository skeleton
├── frontend      # [ACTIVE CHECKOUT] Complete React + Vite UI application
├── backend       # Express.js + Prisma 7 ORM server foundation
├── data          # Synthetic railway datasets (CSV) and generation notebooks
└── AI            # Preliminary AI exploratory notebook (test.ipynb)
```

### Key Directory Responsibilities

| Directory / File | Core Responsibility |
| :--- | :--- |
| `frontend/src/App.jsx` | Declares all client-side routes (`/`, `/dashboard`, `/engineering`, `/trd`, `/st`) using `react-router-dom`. |
| `frontend/src/components/auth/` | Encapsulates login forms, credential fields, and department selection cards. Completely decoupled from app layout. |
| `frontend/src/components/layout/` | Manages the application frame: collapsible navigation sidebar, top header bar, and main container wrappers. |
| `frontend/src/components/shared/` | Holds reusable railway domain widgets (steppers, pipelines, severity selectors, requisition summaries) shared across department views. |
| `frontend/src/components/ui/` | Encapsulates domain-agnostic shadcn/ui primitives built on Radix UI and Tailwind CVA. |
| `frontend/src/data/credentials.js` | Exports `DEMO_ACCOUNTS` supporting temporary demo authentication. |
| `frontend/src/data/departments.js` | Static registry of departments (`engineering`, `st`, `trd`), their color ramps, icons, and metadata. |
| `frontend/src/services/api.js` | Configures the Axios client (`http://localhost:5000/api/v1`) with JWT request interceptors for future backend integration. |

---

## 4. Detailed Frontend Architecture & Data Flow

### Technology Stack
- **Framework:** React 18.3.1 (Functional components, React Hooks).
- **Build Tool:** Vite 5.4.21 (Fast HMR, ES modules, optimized Rollup production bundling).
- **Routing:** React Router v7 (`react-router-dom` 7.18.3).
- **Styling:** Tailwind CSS 3.4.19 with Autoprefixer and PostCSS.
- **UI Primitives:** shadcn/ui patterns built on `@radix-ui` primitives (`@radix-ui/react-checkbox`, `label`, `separator`, `slot`).
- **Icons:** Lucide React (`lucide-react` 0.460.0).
- **HTTP Client:** Axios 1.20.0 (configured for future backend communication).

### Color Tokens & Stitch AI Theme System

The design system merges Indian Railways operational heritage with modern enterprise command-center visual hierarchy. All tokens are configured in `frontend/tailwind.config.js`:

```text
/* Primary Railway Heritage Tokens */
#3B1F16  ── railway-deepBrown      (Headers, primary branding)
#6B3418  ── railway-brown          (Borders, secondary accents, scrollbars)
#F97316  ── railway-orange         (Primary call-to-action buttons, glow)
#EA580C  ── railway-deepOrange     (Hover states, active selection borders)
#F4B942  ── railway-goldenYellow   (Accent pills, warning tags, highlights)
#FFF8EE  ── railway-warmCream      (Main application page backgrounds)
#2B211E  ── railway-mainText       (High-contrast body typography)

/* Stitch AI Command Center Tokens */
#341212  ── primary                (Dark container background)
#4d2626  ── primary-container      (Sidebar background, dark step cards)
#964900  ── secondary              (Brand icon accents, active indicators)
#fc820c  ── secondary-container    (Accent badges, active states)
#fbf9f8  ── surface / background   (Light surface areas)
#f0eded  ── surface-container      (Card backgrounds)
#3A160A  ── sidebar-bg             (Navigation rail background)

/* Semantic Telemetry Tokens */
#D94832  ── critical               (Assets at risk, high severity defects)
#5C8A56  ── success                (Operational health, resource availability)
#ba1a1a  ── error                  (Validation alerts, failed operations)
```

### Component Hierarchy

```text
App.jsx (Router)
│
├── LoginPage.jsx (Route: "/")
│   └── LoginForm.jsx
│       ├── PasswordInput.jsx
│       ├── DepartmentCard.jsx (×3: Engineering, S&T, TRD)
│       └── UI Primitives (Button, Input, Checkbox, Label, Separator)
│
└── SideBarLayout.jsx (Route Wrapper for "/dashboard", "/engineering", "/st", "/trd")
    ├── Header.jsx (Sidebar toggle, Department title, Global search, Alerts, Avatar)
    ├── Sidebar.jsx (Brand header, Navigation links: Dashboard, Maintenance, Tasks, AI Insights)
    │
    └── Page Views:
        ├── DashboardPage.jsx ("/dashboard")
        │   ├── KPI Cards Grid (High Priority, At Risk, Availability, Block Duration)
        │   ├── AI Integrated Railway Planner (Conflict detection, Infeasible badges)
        │   └── Corridor Circular Availability Gauge (NDLS → NZM Route)
        │
        ├── EngineeringPage.jsx ("/engineering")
        │   ├── Bento Form Grid (Asset Select, Section, Work Type, Defect Severity)
        │   ├── SeveritySelector.jsx
        │   ├── WorkflowStepper.jsx (5-Step animated state machine)
        │   └── MaintenanceSummary.jsx
        │
        ├── TRDPage.jsx ("/trd")
        │   ├── Bento Form Grid (OHE assets, Power Block switch, Tower Wagon switch)
        │   ├── SeveritySelector.jsx
        │   ├── ProcessingPipeline.jsx (Vertical TDMS processing flow)
        │   └── MaintenanceSummary.jsx
        │
        └── STPage.jsx ("/st")
            ├── Bento Form Grid (Interlocking, Signals, Disconnection switch)
            ├── SeveritySelector.jsx
            ├── ProcessingPipeline.jsx (Vertical SMMS processing flow)
            └── MaintenanceSummary.jsx
```

### Frontend State Management & Data Flow

1. **Local Form State:** Each department page manages its local form state via `useState` (`formData`).
2. **Dynamic Section Auto-Population:** In `EngineeringPage.jsx`, selecting an `assetId` (e.g., `TRK-1049-A`) automatically looks up and populates the matching `sectionId` (`SEC-ALPHA-NW`) via an internal mapping table.
3. **Simulated Workflow Step Progress:** Submitting a maintenance task triggers an animated progress state machine (`currentStep` progressing from Step 1 to Step 5 via `setTimeout`) providing realistic user feedback.
4. **API Integration Readiness:** While running in demo mode, form submission handlers are already structured with complete JSON payload assemblers and dispatch calls to `submitMaintenanceTask(payload)` in `src/services/api.js`. If the backend is unreachable, the catch block renders a non-blocking notification: `"Failed to submit task. Ensure backend is running."`

---

## 5. Login Architecture & Temporary Demo Authentication

The application currently uses a **frontend-only temporary demo authentication mechanism** designed specifically for demonstrations, peer review, and UI testing.

```
┌─────────────────────────────────────────────────────────────┐
│                       USER ACTIONS                          │
│  1. Enters Employee ID / Email                              │
│  2. Enters Password                                         │
│  3. Clicks Department Card (Engineering, TRD, or S&T)        │
│  4. Clicks "SIGN IN" Button                                 │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│                 FORM VALIDATION (Client-Side)               │
│  • Is email empty?       ──> "Employee ID/Email is required" │
│  • Is password empty?    ──> "Password is required"         │
│  • Is department chosen? ──> "Please select a department"   │
└──────────────────────────────┬──────────────────────────────┘
                               │ (Valid)
                               ▼
┌─────────────────────────────────────────────────────────────┐
│               CREDENTIAL CHECK (DEMO_ACCOUNTS)              │
│  DEMO_ACCOUNTS.find(account =>                              │
│    account.email.toLowerCase() === enteredEmail &&          │
│    account.password === enteredPassword                     │
│  )                                                          │
└──────────────┬──────────────────────────────┬───────────────┘
               │ (No match)                   │ (Account Found)
               ▼                              ▼
┌──────────────────────────────┐ ┌─────────────────────────────┐
│      INVALID CREDENTIALS     │ │     DEPARTMENT VALIDATION   │
│  Show Alert Toast:           │ │  Does selectedDepartment.id │
│  "Invalid email or password" │ │  === account.departmentId?  │
└──────────────────────────────┘ └──────────┬──────────────┬───┘
                                            │              │
                           (Mismatch: No)   │              │ (Match: Yes)
                                            ▼              ▼
┌─────────────────────────────────────────────┐ ┌─────────────────────────────┐
│         DEPARTMENT MISMATCH REJECTED        │ │       LOGIN SUCCESSFUL      │
│  Show Alert Toast:                          │ │  Navigate to account.path:  │
│  "Selected department does not match        │ │  • Engineering ──> /engineering│
│   your account."                            │ │  • TRD         ──> /trd     │
│  (Navigation Blocked)                       │ │  • S&T         ──> /st      │
└─────────────────────────────┘ └─────────────────────────────┘
```

### Temporary Demo Credential Store

Configured in `frontend/src/data/credentials.js`:

```javascript
export const DEMO_ACCOUNTS = [
  {
    departmentId: "engineering",
    departmentName: "Engineering",
    email: "admin@railway.com",
    password: "admin123",
    path: "/engineering",
  },
  {
    departmentId: "trd",
    departmentName: "TRD",
    email: "trd@railway.com",
    password: "trd123",
    path: "/trd",
  },
  {
    departmentId: "st",
    departmentName: "S&T",
    email: "snt@railway.com",
    password: "snt123",
    path: "/st",
  },
];

export const DEMO_CREDENTIALS = DEMO_ACCOUNTS[0];
```

### Step-by-Step Login & Validation Lifecycle

1. **User Interaction:** The user inputs credentials and selects one of the three interactive department cards (`DepartmentCard.jsx`).
2. **Form Validation:** `validateForm()` checks that all three fields (`employeeId`, `password`, `selectedDepartment`) are present.
3. **Account Matching:** The form searches `DEMO_ACCOUNTS` for a matching email and password combination.
4. **Department Matching Enforcement:**
   - If the account is found, the system checks whether the user's selected department card matches the account's assigned `departmentId`.
   - **Mismatched Selection:** If a user enters TRD credentials (`trd@railway.com`) but selects the Engineering card, authentication is rejected with the alert:
     > `"Selected department does not match your account."`
5. **Dynamic Redirection:** Upon a complete match, the router navigates to the department's dedicated path, passing the department metadata in navigation state:
   ```javascript
   navigate(matchingAccount.path, {
     state: { department: selectedDepartment },
   });
   ```

### Explicit Non-Production Disclaimer

> [!WARNING]
> **TEMPORARY DEMO AUTHENTICATION ONLY:**
> - This authentication layer runs **100% inside the client browser**.
> - Passwords are plaintext strings stored in `src/data/credentials.js` for evaluation purposes.
> - No JWT tokens, session cookies, password hashes (bcrypt/argon2), or backend authentication APIs (`/api/v1/auth/login`) are currently engaged.
> - This implementation is designed exclusively for interface testing, UI verification, and hackathon project demonstration.

---

## 6. Git Development Timeline & Commit History

Reconstructed directly from the project's Git commit history (`git log --all --graph --decorate`):

```text
* ca03bd4 (HEAD -> frontend, origin/frontend) updated login page added all the mails
* 52dbc31 updated login page
* 74ec995 aded shadcn components
* dd0b945 feat: implement Operations Intelligence Dashboard and global sidebar routing
*   a7b8a64 Merge branch 'frontend' into frontend
|\  
| * cebb17c Delete frontend/node_modules directory
* | 0365d98 feat: complete login, TRD, S&T, and Engineering pages with backend API integration
|/  
* 415add3 created login page, now redirect using react router
| * 83b0667 (origin/data) updated data info
| * e59231b updated some new rows and columns
| * c446d81 changed data.py to ipynb for better reading and understanding
| * 1339bc4 intial synthetic datasets it will be updated when we got realdatasets
| * c720976 test
|/  
| * 8e33f07 (origin/backend) complete backend foundation and database setup
| * 0c394d8 setup backend dependencies
|/  
| * b7188b5 (origin/AI) test
|/  
* 3d93a44 (origin/main, origin/HEAD, main) Initial commit
```

### Branch Topology
- **`main` (`origin/main`):** Initial repository skeleton.
- **`frontend` (`origin/frontend`):** Active development branch housing the complete React + Vite client.
- **`origin/backend`:** Independent development branch containing Express server setup and Prisma schema.
- **`origin/data`:** Independent data engineering branch containing synthetic CSVs and Jupyter generation scripts.
- **`origin/AI`:** Independent exploratory branch for machine learning models.

### Key Commit Breakdown

#### 1. `3d93a44` — Initial commit
- **Author:** Nitin Dhawan
- **Date:** Tue Aug 25 19:52:01 2026 +0530
- **What Changed:** Created repository with baseline `README.md`.
- **Significance:** Initial project initialization.

#### 2. `415add3` — created login page, now redirect using react router
- **Author:** Someshwar
- **Date:** Wed Aug 26 12:49:15 2026 +0530
- **What Changed:** Introduced the initial React + Vite frontend scaffold, Tailwind CSS configuration, initial `LoginPage.jsx`, `LoginForm.jsx`, `DepartmentCard.jsx`, `PasswordInput.jsx`, and basic UI primitives.
- **Significance:** First working frontend commit translating Stitch AI visual prototypes into React.

#### 3. `cebb17c` — Delete frontend/node_modules directory
- **Author:** Nitin Dhawan
- **Date:** Thu Aug 27 00:23:19 2026 +0530
- **What Changed:** Removed accidentally committed `node_modules` from remote branch history to maintain repository hygiene.

#### 4. `0365d98` — feat: complete login, TRD, S&T, and Engineering pages with backend API integration
- **Author:** Someshwar
- **Date:** Sun Aug 30 19:24:20 2026 +0530
- **What Changed:** Implemented full department portal pages (`EngineeringPage.jsx`, `TRDPage.jsx`, `STPage.jsx`), added `SideBarLayout.jsx`, created `src/services/api.js` Axios client, and connected routes in `App.jsx`.
- **Significance:** Expanded application from a single login view into a multi-department railway maintenance portal.

#### 5. `a7b8a64` — Merge branch 'frontend' into frontend
- **Author:** Someshwar
- **Date:** Mon Aug 31 13:46:04 2026 +0530
- **What Changed:** Unified parallel frontend branches cleanly resolving remote tracking differences.

#### 6. `dd0b945` — feat: implement Operations Intelligence Dashboard and global sidebar routing
- **Author:** Anubhav
- **Date:** Mon Aug 31 15:54:50 2026 +0530
- **What Changed:** Added `DashboardPage.jsx` (`/dashboard`), updated `SideBarLayout.jsx` with active route highlights, refined background grid patterns, and added telemetry KPI cards.
- **Significance:** Created the high-level Command Center dashboard for railway corridor operations.

#### 7. `74ec995` — aded shadcn components
- **Author:** Someshwar
- **Date:** Tue Sep 1 07:19:43 2026 +0530
- **What Changed:** Major UI modernization. Installed and configured official `shadcn/ui` primitives (`Select`, `Switch`, `Alert`, `Badge`, `Progress`, `Avatar`, `Tooltip`, `Textarea`). Extracted layout shell into `Sidebar.jsx` and `Header.jsx`. Extracted reusable domain components (`SeveritySelector`, `MaintenanceSummary`, `ProcessingPipeline`, `WorkflowStepper`).
- **Significance:** Standardized enterprise design system, eliminating native HTML inputs across all department views.

#### 8. `52dbc31` — updated login page
- **Author:** Someshwar
- **Date:** Wed Sep 2 23:59:01 2026 +0530
- **What Changed:** Streamlined `LoginPage.jsx` layout for cleaner responsiveness; adapted `DepartmentCard.jsx` for interactive selection without form auto-submission; added `credentials.js`.
- **Significance:** Focused login experience entirely on client-side department selection.

#### 9. `ca03bd4` — updated login page added all the mails
- **Author:** Someshwar
- **Date:** Fri Sep 11 14:18:12 2026 +0530
- **What Changed:** Expanded `credentials.js` into multi-account `DEMO_ACCOUNTS` array supporting Engineering, TRD, and S&T accounts; updated `LoginForm.jsx` to enforce department matching and route directly to `/engineering`, `/trd`, and `/st`.
- **Significance:** Established role-based demo access control across all three railway departments.

---

## 7. Current Features by Module

### 1. Authentication & Role Selection (`/`)
- **Interactive Department Cards:** Visual selection for Engineering, S&T, and TRD with active orange borders and checkmarks.
- **Show/Hide Password Input:** Native toggle icon for password visibility.
- **Client-Side Form Validation:** Real-time error messages for missing credentials or unselected departments.
- **Role-Based Demo Matching:** Dynamic authentication validating email, password, and department alignment.
- **Alert Feedback Banners:** Distinct color-coded alerts for authentication success, failure, and department mismatches.

### 2. Operations Intelligence Dashboard (`/dashboard`)
- **Macro KPI Telemetry:** Real-time summary cards for High Priority Tasks, Assets at Risk, Resource Availability, and Average Block Duration.
- **Corridor Circular Availability Gauge:** Custom SVG progress ring visualizing corridor score (`52.7 SCORE`) on the `NDLS → NZM` section.
- **AI Integrated Railway Planner Card:** Conflict detection widget highlighting infeasible block requests (`STATUS: INFEASIBLE`) and conflicting asset IDs (`TDMS_08539`).
- **Critical Asset Degradation Panel:** Telemetry tracking for critical section wear.

### 3. Civil & Track Engineering Portal (`/engineering`)
- **Asset-to-Section Auto-Fill:** Select dropdown for asset IDs (`TRK-1049-A`, `SWT-992-B`) that automatically populates the corresponding track section code.
- **Work Type Selector:** Dropdown covering Track Tamping, Track Renewal, Ballast Cleaning, Rail Grinding, and Switch Inspection.
- **Defect Severity Selector:** Segmented control toggling `LOW`, `MEDIUM`, `HIGH`, and `CRITICAL` severity ratings.
- **Operational Window Selectors:** Date and time inputs for due date, earliest start, and latest finish.
- **Logistics Controls:** Inputs for requested duration (minutes), crew size, and machine requirement switch.
- **Animated 5-Step Process Stepper:** Interactive visual timeline animating task submission from creation to CP-SAT optimizer queueing.
- **Live Maintenance Summary Card:** Reactive side card displaying real-time requisition parameters.

### 4. Traction Distribution Portal (`/trd`)
- **OHE Asset Management:** Inputs for overhead equipment asset and section tracking.
- **Specialized Work Types:** OHE Adjustment, Inspection, Insulator Replacement, Contact Wire Splicing, Emergency Breakdown.
- **Prerequisite Safety Switches:** Independent switches for **Power Block Required** (25kV de-energization) and **Tower Wagon Required**.
- **Vertical TDMS Processing Flow Widget:** Status timeline tracking backend data preparation and AI routing.

### 5. Signal & Telecommunication Portal (`/st`)
- **Signaling Asset Controls:** Dedicated inputs for point machines, track circuits, and electronic interlocking units.
- **Interlocking Disconnection Switch:** Safety prerequisite toggle indicating whether formal signal disconnection is required.
- **Vertical SMMS Processing Flow Widget:** Status pipeline tracking signal data ingestion and failure risk calculation.

---

## 8. Current Limitations

To maintain technical transparency, the following limitations are present in the current codebase:

1. **No Backend Persistence:** The frontend does not currently store or retrieve submitted maintenance tasks from a database; submitted tasks update client-side state and trigger simulation animations.
2. **Hardcoded Telemetry Metrics:** Telemetry figures on the Dashboard (e.g., 76% resource availability, 12 high priority tasks) are static constants embedded in JSX.
3. **Unauthenticated Route Guarding:** Routes (`/dashboard`, `/engineering`, `/trd`, `/st`) can be navigated to directly via URL without prior login because client-side auth tokens are not enforced in route wrappers.
4. **No Real-Time WebSocket Updates:** Task statuses do not update in real-time across multiple browsers.

---

## 9. Temporary / Mock Components in Codebase

| Component / File | Current Status | Real Implementation Plan |
| :--- | :--- | :--- |
| `src/data/credentials.js` | Plaintext array of 3 demo accounts | Replace with backend JWT issue endpoint (`/api/v1/auth/login`) and encrypted cookies. |
| `src/components/auth/LoginForm.jsx` | Matches against local `DEMO_ACCOUNTS` | Will call `loginUser()` in `src/services/api.js` and store Bearer token in localStorage/cookies. |
| `src/pages/DashboardPage.jsx` | Static KPI numbers & SVG score ring | Will fetch aggregated metrics from `/api/v1/dashboard/metrics`. |
| `WorkflowStepper.jsx` | Client-side `setTimeout` animation | Will poll task status from backend job queue (Celery/BullMQ/Redis) based on real optimizer progress. |
| `src/services/api.js` | Configured Axios client pointing to localhost:5000 | Will connect to live backend microservices. |

---

## 10. Planned Backend, Database & AI Integration

The system's target production architecture is established in the repository's `backend` branch and project documentation:

```
┌─────────────────────────────────────────────────────────────┐
│                   REACT + VITE FRONTEND                     │
│  (DashboardPage, EngineeringPage, TRDPage, STPage, Login)   │
└──────────────────────────────┬──────────────────────────────┘
                               │ HTTPS / JSON REST API
                               ▼
┌─────────────────────────────────────────────────────────────┐
│                 NODE.JS / EXPRESS.JS BACKEND                │
│                 (Located on branch: backend)                │
│  • JWT Authentication Middleware (/api/v1/auth)             │
│  • Maintenance Task Dispatcher (/api/v1/maintenance)        │
│  • Corridor Health Telemetry Aggregator (/api/v1/dashboard) │
└──────────────┬──────────────────────────────┬───────────────┘
               │                              │
               │ Prisma 7 ORM                 │ REST / gRPC Dispatch
               ▼                              ▼
┌──────────────────────────────┐ ┌─────────────────────────────┐
│     POSTGRESQL DATABASE      │ │      AI / CP-SAT ENGINE     │
│  • Users & Departments       │ │  (Python / Google OR-Tools) │
│  • Sections & Stations       │ │  • Conflict Resolution      │
│  • Historical Blocks         │ │  • Priority Scoring Matrix  │
│  • Active Maintenance Tasks  │ │  • Optimal Slot Allocation  │
└──────────────────────────────┘ └─────────────────────────────┘
```

### Express.js REST API Layer
Found on `origin/backend`:
- Built on Express 5.2.1, Node.js ES Modules.
- Structured with modular routers (`routes/`), controllers, and centralized error handling middleware (`middleware/errorHandler.js`).
- Base endpoint: `http://localhost:5000/api/v1`.

### Prisma ORM & PostgreSQL Database
Found on `origin/backend`:
- Uses Prisma 7.10.0 with PostgreSQL adapter (`@prisma/adapter-pg`).
- Configured in `backend/prisma/schema.prisma` with initial database migrations (`migrations/20260827034743_init/migration.sql`).
- Models planned for `User`, `Department`, `MaintenanceTask`, `Section`, `CorridorScore`, and `Resource`.

### Google OR-Tools CP-SAT & ML Optimization Engine
- **Solver Technology:** Google OR-Tools Constraint Programming (CP-SAT) solver for discrete maintenance slot scheduling.
- **Inputs:** Requisition duration, section headway constraints, train timetable forecasts (goods & passenger), crew availability, and required track machinery.
- **Objective Function:** Minimize train schedule disruptions while maximizing total maintenance track km completed.

---

## 11. Project Status Matrix

| Subsystem / Area | Current Status | Technical Implementation Notes |
| :--- | :--- | :--- |
| **Visual Design Concept** | **Completed** | Designed using Google Stitch AI; defined color ramps, typography, and patterns. |
| **React Frontend Framework** | **Completed** | React 18, Vite 5, Tailwind CSS, shadcn/ui primitives. Clean build (`npm run build`). |
| **Login User Interface** | **Completed** | Responsive split layout, department cards, show/hide password, alert toasts. |
| **Demo Authentication** | **Completed (Demo Only)** | Client-side validation against `DEMO_ACCOUNTS` in `credentials.js`. |
| **Role-Based Direct Routing** | **Completed** | Engineering $\rightarrow$ `/engineering`, TRD $\rightarrow$ `/trd`, S&T $\rightarrow$ `/st`. |
| **Department Selection Mismatch Check** | **Completed** | Rejects mismatched department logins with descriptive toast notification. |
| **Engineering Maintenance Portal** | **Completed (UI & Flow)** | Full form controls, dynamic section auto-fill, 5-step animated stepper. |
| **TRD Maintenance Portal** | **Completed (UI & Flow)** | Full form controls, Power Block & Tower Wagon switches, TDMS pipeline. |
| **S&T Maintenance Portal** | **Completed (UI & Flow)** | Full form controls, Interlocking Disconnection switch, SMMS pipeline. |
| **Operations Intelligence Dashboard** | **Completed (UI & Flow)** | KPI cards, AI Planner conflict cards, Corridor availability circular gauge. |
| **Backend API Services** | **In Progress / Branch** | Initial Express server & health route created on `origin/backend`. |
| **Database & Schema** | **In Progress / Branch** | Prisma 7 schema and migrations configured on `origin/backend`. |
| **Synthetic Datasets** | **Completed / Branch** | 9 domain CSV datasets and generation scripts available on `origin/data`. |
| **AI / CP-SAT Solver Integration** | **Planned / Future** | Form payloads structured; solver engine connection planned for Stage 8. |
| **Production JWT Authentication** | **Planned / Future** | Will replace demo credentials with signed JWT access/refresh tokens. |
| **Cloud Deployment** | **Planned / Future** | Vercel (Frontend) and Render/Railway (Backend & Database) ready. |

---

## 12. How to Run & Test the Application

### Prerequisites
- Node.js 18.x or higher
- npm 9.x or higher

### Installation & Execution Steps

1. **Clone the repository and switch to the frontend branch:**
   ```bash
   git clone https://github.com/nitindhawan29/RailwayBlockAI.git
   cd RailwayBlockAI
   git checkout frontend
   ```

2. **Navigate to the frontend directory:**
   ```bash
   cd frontend
   ```

3. **Install dependencies:**
   ```bash
   npm install
   ```

4. **Start the Vite development server:**
   ```bash
   npm run dev
   ```
   The application will launch at `http://localhost:5173/` (or `http://localhost:5174/` if 5173 is occupied).

5. **Build for production verification:**
   ```bash
   npm run build
   ```
   Generates optimized production assets in `frontend/dist/` without compilation errors.

---

### Verifying All 3 Demo Login Flows

Use the following credentials on the login screen (`/`):

#### 1. Civil & Track Engineering Portal
- **Step 1:** Click on the **Engineering** department card (orange highlight).
- **Step 2:** Enter Email: `admin@railway.com`
- **Step 3:** Enter Password: `admin123`
- **Step 4:** Click **SIGN IN**.
- **Expected Outcome:** Navigates directly to `/engineering`.

#### 2. Traction Distribution (TRD) Portal
- **Step 1:** Click on the **TRD** department card (orange highlight).
- **Step 2:** Enter Email: `trd@railway.com`
- **Step 3:** Enter Password: `trd123`
- **Step 4:** Click **SIGN IN**.
- **Expected Outcome:** Navigates directly to `/trd`.

#### 3. Signal & Telecommunication (S&T) Portal
- **Step 1:** Click on the **S&T** department card (orange highlight).
- **Step 2:** Enter Email: `snt@railway.com`
- **Step 3:** Enter Password: `snt123`
- **Step 4:** Click **SIGN IN**.
- **Expected Outcome:** Navigates directly to `/st`.

#### 4. Verifying Department Mismatch Rejection
- **Test:** Select the **Engineering** card, but enter TRD credentials (`trd@railway.com` / `trd123`).
- **Expected Outcome:** Login is rejected. Red toast displays:
  > *"Selected department does not match your account."*
- **Test:** Select the **TRD** card, but enter S&T credentials (`snt@railway.com` / `snt123`).
- **Expected Outcome:** Login is rejected with the same mismatch toast.

---

## 13. Branch & Git Collaboration Workflow

```text
       origin/main ──────● (Initial Commit: 3d93a44)
                         │
        ┌────────────────┼────────────────┬────────────────┐
        ▼                ▼                ▼                ▼
   origin/data     origin/AI       origin/backend    frontend (Active UI)
   (CSVs & EDA)    (Notebooks)     (Express+Prisma)  │
                                                     ├─ 415add3 (Login Page)
                                                     ├─ 0365d98 (Dept Portals)
                                                     ├─ dd0b945 (Dashboard)
                                                     ├─ 74ec995 (shadcn/ui)
                                                     ├─ 52dbc31 (Login Update)
                                                     └─ ca03bd4 (Multi-Account Demo Auth)
```

- **Feature Isolation:** New features are developed on topic branches before merging into `frontend`.
- **Clean Commits:** Commit messages follow conventional commit standards (`feat:`, `fix:`, `refactor:`).
- **Zero Build Warnings:** Every commit pushed to `frontend` must compile cleanly via `npm run build`.

---
*IMPLEMENTATION.md — RailwayBlockAI Technical System Documentation.*
