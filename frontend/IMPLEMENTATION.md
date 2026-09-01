# IMPLEMENTATION.md: Railway Block AI Frontend shadcn/ui Migration Plan

> [!IMPORTANT]
> **PLANNING-ONLY PHASE:** Do NOT modify any source code yet. This document serves as the complete, step-by-step blueprint for migrating non-login pages to `shadcn/ui` without altering the existing visual design, color tokens, layout geometry, or business logic.

---

## 1. Implementation Objective

### 1.1 Scope of Migration
- **Target Components:** Non-login pages and layout elements:
  - `src/components/layout/SideBarLayout.jsx`
  - `src/pages/DashboardPage.jsx`
  - `src/pages/EngineeringPage.jsx`
  - `src/pages/STPage.jsx`
  - `src/pages/TRDPage.jsx`
- **Goal:** Replace raw HTML controls, custom CSS toggle switches, native dropdown selects, and un-standardized containers with official `shadcn/ui` components (`Select`, `Switch`, `Alert`, `Badge`, `Progress`, `Avatar`, `Tooltip`, `Card`, `Button`, `Input`).

### 1.2 Explicit Exclusions
- **Login Page Excluded:** The Login page is already implemented with `shadcn/ui` and will not be modified.
  - `src/pages/LoginPage.jsx` — **UNTOUCHED**
  - `src/components/auth/LoginForm.jsx` — **UNTOUCHED**
  - `src/components/auth/DepartmentCard.jsx` — **UNTOUCHED**
  - `src/components/auth/PasswordInput.jsx` — **UNTOUCHED**

### 1.3 Strict Constraints & Guarantees
- **Visual Design:** 100% preservation of colors, typography, background patterns (`.bg-railway-pattern`, `.bg-grid-pattern`), glassmorphic styling, and spacing.
- **Functionality:** 100% preservation of React state, form submission handlers, custom step animations, and API integration with `src/services/api.js`.
- **No Redesign:** This is a component refactoring and standardization task, NOT a website redesign.

---

## 2. Current Architecture

```text
App
├── Login
└── Application
    └── SideBarLayout
        ├── Dashboard
        ├── Engineering
        ├── S&T
        └── TRD
```

### 2.1 Component Interaction & Data Flow
1. **Routing (`src/App.jsx`):** `react-router-dom` manages routes (`/` for `LoginPage`, `/dashboard` for `DashboardPage`, `/engineering` for `EngineeringPage`, `/st` for `STPage`, `/trd` for `TRDPage`).
2. **Layout Shell (`SideBarLayout.jsx`):** Wraps all application routes. Holds sidebar collapse state (`isSidebarOpen`), brand navigation links, and the top navbar (search, notifications, avatar).
3. **Department Pages (`EngineeringPage`, `STPage`, `TRDPage`):** Manage local form state (`formData`), validation, submission animations (`isSubmitting`, `currentStep`), and dispatch payload requests to `src/services/api.js`.
4. **Dashboard Page (`DashboardPage`):** Displays telemetry KPIs, AI Planner recommendations, and corridor availability scores.
5. **API Layer (`src/services/api.js`):** Axios instance configured with base URL and JWT Bearer authorization interceptors.

---

## 3. Target Architecture

The target directory structure organizes UI primitives, auth components, layout wrappers, and shared domain components:

```text
src/
├── components/
│   ├── ui/                         # shadcn/ui primitives
│   │   ├── alert.jsx               # Alert banner component
│   │   ├── avatar.jsx              # Avatar primitive
│   │   ├── badge.jsx               # Status badge primitive
│   │   ├── button.jsx              # Existing shadcn button
│   │   ├── card.jsx                # Existing shadcn card
│   │   ├── checkbox.jsx            # Existing shadcn checkbox
│   │   ├── collapsible.jsx         # Collapsible primitive for sidebar
│   │   ├── dialog.jsx              # Dialog primitive for modals
│   │   ├── input.jsx               # Existing shadcn input
│   │   ├── label.jsx               # Existing shadcn label
│   │   ├── progress.jsx            # Progress bar primitive
│   │   ├── select.jsx              # Dropdown select primitive
│   │   ├── separator.jsx           # Existing shadcn separator
│   │   ├── sheet.jsx               # Sheet primitive for mobile drawer
│   │   ├── switch.jsx              # Toggle switch primitive
│   │   ├── textarea.jsx            # Textarea primitive
│   │   └── tooltip.jsx             # Tooltip primitive
│   │
│   ├── auth/                       # [UNTOUCHED] Login & Auth components
│   │   ├── DepartmentCard.jsx
│   │   ├── LoginForm.jsx
│   │   └── PasswordInput.jsx
│   │
│   ├── layout/                     # Application shell layout
│   │   ├── SideBarLayout.jsx       # Refactored layout shell
│   │   ├── Header.jsx              # [NEW] Extracted top navbar
│   │   └── Sidebar.jsx             # [NEW] Extracted navigation sidebar
│   │
│   └── shared/                     # [NEW] Extracted domain components
│       ├── MaintenanceSummary.jsx  # Shared summary side card
│       ├── ProcessingPipeline.jsx  # Shared AI flow widget
│       └── WorkflowStepper.jsx     # Shared 5-step animated timeline
│
├── pages/
│   ├── DashboardPage.jsx           # Refactored dashboard
│   ├── EngineeringPage.jsx         # Refactored engineering portal
│   ├── STPage.jsx                  # Refactored S&T portal
│   ├── TRDPage.jsx                 # Refactored TRD portal
│   └── LoginPage.jsx               # [UNTOUCHED] Login page
```

### File Status Categorization
- **Existing (Unchanged):** `LoginPage.jsx`, `LoginForm.jsx`, `DepartmentCard.jsx`, `PasswordInput.jsx`, `departments.js`, `api.js`, `utils.js`.
- **Existing (To Be Refactored):** `SideBarLayout.jsx`, `DashboardPage.jsx`, `EngineeringPage.jsx`, `STPage.jsx`, `TRDPage.jsx`.
- **New (shadcn Primitives):** `select.jsx`, `switch.jsx`, `alert.jsx`, `badge.jsx`, `progress.jsx`, `avatar.jsx`, `tooltip.jsx`, `dialog.jsx`, `collapsible.jsx`, `sheet.jsx`, `textarea.jsx`.
- **New (Extracted Shared Components):** `Header.jsx`, `Sidebar.jsx`, `MaintenanceSummary.jsx`, `ProcessingPipeline.jsx`, `WorkflowStepper.jsx`.

> *Note: These files are not created during this planning phase.*

---

## 4. shadcn Component Installation Plan

The following CLI command will be executed during Phase 2 of implementation:

```bash
npx shadcn@latest add select switch alert badge progress avatar tooltip dialog collapsible sheet textarea
```

### Component Justification & Usage Matrix

| shadcn Component | Dependency / Package | Required For | Replaces Existing UI |
| :--- | :--- | :--- | :--- |
| **`Select`** | `@radix-ui/react-select` | Asset & Work Type dropdowns in Engineering, S&T, TRD | Native HTML `<select>` elements |
| **`Switch`** | `@radix-ui/react-switch` | Machine Req., Disconnection, Power Block, Tower Wagon toggles | Custom CSS `.toggle-checkbox` inputs |
| **`Alert`** | Radix / Custom SVG | Status feedback banners (`statusMsg`) | Inline success/error `div` banners |
| **`Badge`** | CVA / Tailwind | Status tags (`STATUS: INFEASIBLE`), Asset IDs, Impact levels | Inline custom `span` pill badges |
| **`Progress`** | `@radix-ui/react-progress` | Stepper connection bar & resource load indicators | Inline custom CSS width bars |
| **`Avatar`** | `@radix-ui/react-avatar` | Header user avatar with initials fallback | Raw `<img>` tag with UI-Avatars URL |
| **`Tooltip`** | `@radix-ui/react-tooltip` | Quick action icons & icon-only buttons | Native title attributes |
| **`Textarea`** | Native / shadcn Input extension | Remarks and special instructions fields | Raw HTML `<textarea>` elements |
| **`Collapsible`** | `@radix-ui/react-collapsible` | Desktop sidebar collapse animation wrapper | Raw CSS width toggle transition |
| **`Sheet`** | `vaul` / Radix Dialog | Responsive mobile navigation sidebar drawer | Mobile responsive flex drawer |

---

## 5. Component-by-Component Migration Plan

| Existing Component/UI | Current Implementation | Target shadcn Component | Target File | Difficulty | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Submit Buttons** | Raw HTML `<button>` | `shadcn Button` | `EngineeringPage`, `STPage`, `TRDPage` | 🟢 Easy | Retain orange/warm brown gradient styling via `className`. |
| **Severity Selector** | Raw HTML buttons & radio inputs | `shadcn Button` / `ToggleGroup` | `EngineeringPage`, `STPage`, `TRDPage` | 🟡 Medium | Preserve color states: Critical (Red), High/Urgent (Orange), Low/Med (Stone). |
| **Text/Date/Time Inputs** | Raw HTML `<input>` | `shadcn Input` | `EngineeringPage`, `STPage`, `TRDPage` | 🟢 Easy | Retain font-mono date/time pickers and focus glow. |
| **Work Type / Asset Dropdowns** | Raw HTML `<select>` | `shadcn Select` | `EngineeringPage`, `STPage`, `TRDPage` | 🟡 Medium | Map `onValueChange` to form state update handlers. |
| **Toggle Switches** | Custom CSS `.toggle-checkbox` | `shadcn Switch` | `EngineeringPage`, `STPage`, `TRDPage` | 🟢 Easy | Map `onCheckedChange` to boolean state fields. |
| **Form Container Cards** | Raw `<div className="bg-surface-container-lowest...">` | `shadcn Card` | `EngineeringPage`, `STPage`, `TRDPage` | 🟢 Easy | Maintain ambient shadow and orange top border accent bar. |
| **Status Banners** | Raw `<div className="p-4 bg-emerald-100...">` | `shadcn Alert` | `EngineeringPage`, `STPage`, `TRDPage` | 🟢 Easy | Use `variant="default"` or `variant="destructive"`. |
| **KPI & Asset Badges** | Raw `<span className="px-3 py-1...">` | `shadcn Badge` | All non-login pages | 🟢 Easy | Preserve font-mono tags (`TDMS_08539`, `NDLS`, `NZM`). |
| **User Profile Avatar** | Raw `<img>` tag | `shadcn Avatar` | `SideBarLayout` / `Header` | 🟢 Easy | Include fallback initials `AD` for Admin. |
| **Global Search Input** | Raw `<input type="text">` | `shadcn Input` | `SideBarLayout` / `Header` | 🟢 Easy | Wrap with Lucide `Search` icon. |
| **Notification Toggle** | Raw `<button>` with dot | `shadcn Button` + `Badge` | `SideBarLayout` / `Header` | 🟢 Easy | Ghost button variant with absolute error dot. |
| **Collapsible Sidebar** | Custom flex container with CSS transitions | `shadcn Collapsible` / `Sheet` | `SideBarLayout` / `Sidebar` | 🔴 Hard | Preserve exact `#3A160A` background color and active link highlights. |
| **Corridor Circular Score** | Custom CSS SVG circle | *Custom Component in shadcn Card* | `DashboardPage` | 🟡 Medium | Keep SVG circular calculation custom; place inside `shadcn Card`. |
| **5-Step Workflow Stepper** | Custom step array + timeout animation | `WorkflowStepper` using `Progress` | `EngineeringPage` | 🟡 Medium | Preserve step state machine logic (`currentStep`); replace nodes with shadcn primitives. |
| **AI System Processing Flow** | Custom vertical flexbox chain | `ProcessingPipeline` using `Badge` | `STPage`, `TRDPage` | 🟡 Medium | Preserve dark container styling (`#4d2626`) and vertical node connectors. |
| **Request Summary Card** | Custom flex panel | `MaintenanceSummary` using `Card` | `EngineeringPage`, `STPage`, `TRDPage` | 🟢 Easy | Render key-value telemetry pairs cleanly inside `Card`. |

---

## 6. SideBarLayout Implementation Plan

### 6.1 Sidebar Component (`src/components/layout/Sidebar.jsx`)
- **Current Behavior:** `<nav>` element with conditional class `w-[280px] translate-x-0` vs `w-0 -translate-x-full`.
- **Target Implementation:**
  - Reconstruct desktop container using `shadcn/ui` `Collapsible` or styled flex container.
  - Implement mobile navigation drawer using `shadcn/ui` `Sheet`.
  - Replace nav links with a reusable item component styled with `shadcn Button` ghost variants.
  - **State Preservation:** Retain `isDashboard = location.pathname === "/dashboard"` active route styling (`border-l-4 border-secondary bg-primary/10 text-secondary font-bold`).
  - **Animations:** Maintain smooth 300ms transition duration.

### 6.2 Header Component (`src/components/layout/Header.jsx`)
- **Sidebar Toggle:** `shadcn Button` (variant `ghost`, size `icon`) toggling `isSidebarOpen`. Icons: Lucide `PanelLeftOpen` / `PanelLeftClose` or Material `menu_open`/`menu`.
- **Department Title:** `<h2 className="text-[24px] font-extrabold text-secondary tracking-tight uppercase">` displaying dynamic `departmentName` prop.
- **Global Search:** `shadcn Input` with left-aligned Lucide `Search` icon.
- **Notifications:** `shadcn Button` (variant `ghost`, size `icon`) with absolute red indicator dot.
- **User Profile:** `shadcn Avatar` (`AvatarImage` + `AvatarFallback`).

> **Visual Preservation Guarantee:** No changes to background color (`bg-surface`), borders (`border-b border-outline-variant`), height (`h-16`), or sticky positioning.

---

## 7. DashboardPage Implementation Plan

### 7.1 Page Header
- Page Title: `Operations Intelligence Dashboard` (`text-text-primary text-3xl font-bold`).
- Subtitle: `Real-time telemetry and AI planning insights.`.
- Sync Indicator: Font-mono timestamp (`Last sync: Just now`).

### 7.2 KPI Cards Grid (4 Columns)
- Convert containers to `shadcn Card` primitives.
- Preserve left border accent colors:
  - High Priority Tasks: `border-l-4 border-l-primary`
  - Assets at Risk: `border-l-4 border-l-critical`
  - Resource Availability: `border-l-4 border-l-success`
  - Avg Block Status: `border-l-4 border-l-secondary`

### 7.3 AI Integrated Railway Planner
- Outer container: `shadcn Card` with `CardHeader` and `CardContent`.
- Status Indicator: `shadcn Badge` (`variant="destructive"`, text `STATUS: INFEASIBLE`).
- Conflict Tasks: Render task tags (`TDMS_08539`, `TDMS_08542`) using `shadcn Badge`.
- Action Button: `shadcn Button` (outline variant) for "View Scheduling Conflicts".

### 7.4 Corridor Availability Score
- **Explicit Instruction:** The custom circular score gauge (`52.7 SCORE`) remains a **custom SVG/CSS component**. It will be wrapped inside a `shadcn Card` container without altering its circular display logic.

---

## 8. EngineeringPage Implementation Plan

### 8.1 Form Controls Migration
- **Asset ID Select:** `shadcn Select` (`TRK-1049-A`, `SWT-992-B`, `BRG-400-X`). On change, update `assetId` state and auto-populate `sectionId` using `sectionMap`.
- **Section ID Input:** Read-only `shadcn Input` displaying auto-filled section ID.
- **Work Type Select:** `shadcn Select` (`Track Tamping`, `Track Renewal`, `Ballast Cleaning`, `Rail Grinding`, `Switch Inspection`).
- **Defect Severity Selector:** Segmented `shadcn Button` group updating `defectSeverity` (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`).
- **Timings (Due Date, Earliest Start, Latest Finish):** Font-mono `shadcn Input` controls (`type="date"`, `type="time"`).
- **Logistics (Duration, Crew Size):** Numeric `shadcn Input` controls.
- **Machine Required Toggle:** `shadcn Switch` mapped to boolean state `machineReq`.
- **Remarks:** `shadcn Textarea` for safety notes.
- **Status Alert:** `shadcn Alert` rendering submission status messages.
- **Submit Button:** `shadcn Button` displaying processing spinner icon when `isSubmitting` is true.

### 8.2 Summary Card & Map Preview Widget
- Summary panel: Wrapped in `shadcn Card` displaying live form state preview.
- Geolocation Map Snippet: Preserved as custom image overlay box with `sectionId` badge.

### 8.3 Five-Step Workflow Stepper
> **Explicit Instruction:** "Preserve the existing workflow state and animation logic. Only migrate its surrounding UI primitives."
- Keep `currentStep` (1 to 5) state machine and `setTimeout` animation logic.
- Replace connecting line with `shadcn Progress` or styled bar.
- Replace step indicators with `shadcn Badge` / step icon nodes.

---

## 9. STPage Implementation Plan

### 9.1 Form Controls Migration
- **Asset ID & Section ID:** `shadcn Input` text controls.
- **Work Type:** `shadcn Select` (`Signal Maintenance`, `Point Machine Maintenance`, `Track Circuit Repair`, `Level Crossing Inspection`).
- **Defect Severity:** Radio/button group using `shadcn Button` primitives (`CRITICAL`, `HIGH`, `MEDIUM`).
- **Timing & Logistics:** `shadcn Input` controls (`type="datetime-local"`, `type="number"`).
- **Disconnection Required Toggle:** `shadcn Switch` mapped to boolean state `disconnectionRequired`.
- **Remarks:** `shadcn Textarea`.
- **Status Alert:** `shadcn Alert` component.
- **Submit Button:** `shadcn Button` displaying loading state.

### 9.2 Request Summary & System Flow
- **Request Summary Card:** `shadcn Card` displaying live asset, type, severity, and disconnection requirement status.
- **AI Processing Pipeline:** Dark theme (`bg-primary-container`) card with vertical node connector lines displaying `Step 1: SMMS DATA SUBMITTED`, `Step 2: BACKEND VALIDATION`, `Step 3: AI FAILURE RISK`.

---

## 10. TRDPage Implementation Plan

### 10.1 Form Controls Migration
- **Asset Identification:** `shadcn Input` for `assetId` and `sectionId`.
- **Work Type Select:** `shadcn Select` (`OHE Adjustment`, `OHE Inspection`, `Insulator Replacement`, `Contact Wire Splicing`, `Emergency Breakdown`).
- **Defect Severity:** Radio group mapped to `defectSeverity` (`LOW` Routine, `HIGH` Urgent, `CRITICAL` Critical).
- **Operational Timings:** `shadcn Input` for proposed date (`type="date"`), duration, and crew size.
- **Prerequisite Toggles:** Two `shadcn Switch` controls for `powerBlockRequired` and `towerWagonRequired`.
- **Remarks:** `shadcn Textarea`.
- **Status Alert:** `shadcn Alert` component.
- **Submit Button:** `shadcn Button` displaying submission state.

### 10.2 Summary & Processing Flow
- **TRD Request Summary:** `shadcn Card` rendering Est. Impact, Resource Load, and Power Block request status.
- **System Processing Flow Widget:** Dark container rendering `TDMS DATA READY` and `BACKEND & AI ROUTING` steps.

---

## 11. Forms & State Preservation

> **CRITICAL RULE:** UI migration must not modify business logic unless required to adapt an event API to the new shadcn component.

### 11.1 State Mapping & Event Adapters

#### 1. Dropdown Select Adapter (`native <select>` vs `shadcn Select`)
Native HTML `<select>` passes `e.target.value` via `onChange`. `shadcn Select` passes the direct string value via `onValueChange`:
```javascript
// Before (Native select)
<select name="workType" value={formData.workType} onChange={handleChange}>

// Target Adapter (shadcn Select)
<Select 
  value={formData.workType} 
  onValueChange={(val) => setFormData(prev => ({ ...prev, workType: val }))}
>
  <SelectTrigger><SelectValue placeholder="Select Work Type" /></SelectTrigger>
  <SelectContent>
    <SelectItem value="OHE Adjustment">OHE Adjustment</SelectItem>
  </SelectContent>
</Select>
```

#### 2. Switch Toggle Adapter (`native <input type="checkbox">` vs `shadcn Switch`)
Native checkbox passes `e.target.checked`. `shadcn Switch` passes boolean `checked` directly via `onCheckedChange`:
```javascript
// Before (Native checkbox)
<input type="checkbox" checked={formData.powerBlockRequired} onChange={handleChange} />

// Target Adapter (shadcn Switch)
<Switch 
  checked={formData.powerBlockRequired} 
  onCheckedChange={(checked) => setFormData(prev => ({ ...prev, powerBlockRequired: checked }))} 
/>
```

#### 3. Form Submission Handler (`handleSubmit`)
Form submission logic, validation checks, payload assembly, and `submitMaintenanceTask` API calls will remain 100% identical.

---

## 12. API & Backend Protection

The migration is **UI-focused only**. The following files and configurations must NOT be altered:

- **`src/services/api.js`:** Axios instance, base URL (`http://localhost:5000/api/v1`), request interceptor for JWT Bearer token, and endpoint functions (`loginUser`, `submitMaintenanceTask`) must remain completely untouched.
- **Request Payloads:** Exact JSON keys (`assetId`, `sectionId`, `workType`, `defectSeverity`, `dueDate`, `earliestStart`, `latestFinish`, `requestedDurationMin`, `requestedCrewSize`, `machineRequired`, `disconnectionRequired`, `powerBlockRequired`, `towerWagonRequired`, `remarks`) must be preserved without modification.

---

## 13. Styling Preservation Plan

### 13.1 Exact Railway & Operational Color Tokens
All shadcn components will be styled using Tailwind classes referencing the exact color tokens defined in `tailwind.config.js`:

```text
#3B1F16  /* railway-deepBrown */
#6B3418  /* railway-brown */
#F97316  /* railway-orange */
#EA580C  /* railway-deepOrange */
#F4B942  /* railway-goldenYellow */
#FFF8EE  /* railway-warmCream */
#2B211E  /* railway-mainText */
#341212  /* primary */
#4d2626  /* primary-container */
#964900  /* secondary */
#fc820c  /* secondary-container */
#fbf9f8  /* surface / background */
#f0eded  /* surface-container */
#FFFFFF  /* surface-elevated */
#D94832  /* critical */
#ba1a1a  /* error */
#5C8A56  /* success */
#3A160A  /* sidebar-bg */
```

### 13.2 Styling System Preservation
- **Global CSS Utility Classes:** Retain `.bg-railway-pattern`, `.bg-warm-pattern`, `.railway-glass`, `.bg-grid-pattern`, `.shadow-ambient`, `.shadow-elevated`, and `.border-subtle` in `src/index.css`.
- **Custom Scrollbars:** Retain warm brown/orange WebKit scrollbar rules.
- **Typography:** Retain font family stack (`Plus Jakarta Sans`, `Inter`, `JetBrains Mono` for mono data).
- **Component Customization:** Customize shadcn components via `className` and CVA variant extensions rather than modifying global CSS variables that would override existing theme tokens.

---

## 14. Responsive Design Plan

The responsive layout behavior must match the existing interface across all screen tiers:

| Layout Region | Mobile (`<640px`) | Tablet (`640px - 1024px`) | Desktop / XL (`>1280px`) |
| :--- | :--- | :--- | :--- |
| **Sidebar Navigation** | Hidden in drawer / collapsed (`Sheet`) | Collapsible icon rail | Fixed 280px width (`w-[280px]`) |
| **Dashboard KPI Grid** | 1 Column (`grid-cols-1`) | 2 Columns (`sm:grid-cols-2`) | 4 Columns (`lg:grid-cols-4`) |
| **Dashboard Main Content** | 1 Column (`grid-cols-1`) | 1 Column (`grid-cols-1`) | 2 Columns (8 cols / 4 cols) |
| **Engineering Bento Grid** | 1 Column (`grid-cols-1`) | 1 Column (`grid-cols-1`) | 12 Columns (`xl:grid-cols-12`) |
| **S&T Form & Summary** | 1 Column flex column | 1 Column flex column | 2 Columns flex row (`xl:w-[380px]`) |
| **TRD Bento Grid** | 1 Column (`grid-cols-1`) | 1 Column (`grid-cols-1`) | 12 Columns (8 cols / 4 cols) |

---

## 15. Custom Components That Should Remain Custom

The following specialized UI components serve unique visualization or animation roles and will **NOT** be replaced by standard shadcn primitives. They will be wrapped inside `shadcn Card` containers:

1. **Corridor Availability Circular Score (`DashboardPage`):** Custom SVG/CSS progress ring displaying `52.7 SCORE` and route indicator (`NDLS -> NZM`).
2. **5-Step Animated Workflow Timeline (`EngineeringPage`):** Multi-step animated process stepper with state-driven connecting progress line.
3. **AI System Processing Flow Pipeline (`STPage`, `TRDPage`):** Vertical step node connector displaying backend & AI validation pipeline steps.
4. **Geolocation Map Preview Widget (`EngineeringPage`):** Decorative satellite/grid map snippet overlay box.

---

## 16. Reusable Components to Extract

To eliminate duplicate code across `EngineeringPage`, `STPage`, and `TRDPage`, the following shared domain components will be extracted into `src/components/shared/`:

```text
src/components/shared/
├── MaintenanceSummary.jsx
├── ProcessingPipeline.jsx
└── WorkflowStepper.jsx
```

### Shared Component Details

1. **`MaintenanceSummary.jsx`**
   - **Purpose:** Renders live request summary preview card.
   - **Used In:** `EngineeringPage`, `STPage`, `TRDPage`.
   - **Props:** `assetId`, `sectionId`, `workType`, `defectSeverity`, `timeframe`, `logistics`, `specialFlags`.
   - **Internal Primitives:** `shadcn Card`, `CardHeader`, `CardTitle`, `CardContent`, `Badge`.

2. **`ProcessingPipeline.jsx`**
   - **Purpose:** Renders dark-themed vertical AI system flow timeline.
   - **Used In:** `STPage`, `TRDPage`.
   - **Props:** `title`, `steps` (array of step objects with status).
   - **Internal Primitives:** `shadcn Card`, `Badge`.

3. **`WorkflowStepper.jsx`**
   - **Purpose:** Renders 5-step animated process stepper.
   - **Used In:** `EngineeringPage` (and scalable to other portals).
   - **Props:** `currentStep`, `steps`.
   - **Internal Primitives:** `shadcn Progress`, `Badge`.

---

## 17. Migration Order

The migration will be executed strictly in the following 13-stage sequence:

```text
1. Verify shadcn configuration (components.json & utils.js)
        ↓
2. Add required shadcn components (npx shadcn add...)
        ↓
3. Convert shared UI primitives (Select, Switch, Alert, Badge, Avatar)
        ↓
4. Convert SideBarLayout (Header & Sidebar subcomponents)
        ↓
5. Convert DashboardPage (KPI Cards, AI Planner, Corridor wrapper)
        ↓
6. Convert EngineeringPage (Form inputs, Selects, Switch, Stepper wrapper)
        ↓
7. Convert STPage (Form inputs, Selects, Disconnection switch, Flow wrapper)
        ↓
8. Convert TRDPage (Form inputs, Selects, Power Block/Tower Wagon switches)
        ↓
9. Extract genuinely reusable components (MaintenanceSummary, ProcessingPipeline)
        ↓
10. Run build (npm run build)
        ↓
11. Test functionality (Form state, validation, API submissions)
        ↓
12. Test responsive layouts (Mobile, Tablet, Desktop viewports)
        ↓
13. Perform visual comparison (Zero visual regression check)
```

---

## 18. Risk Assessment

| Feature / Area | Risk | Difficulty | Potential Regression | Mitigation Strategy |
| :--- | :--- | :--- | :--- | :--- |
| **Sidebar Collapse State** | Medium | 🔴 Hard | Sidebar state toggle breaking layout width or content squishing. | Retain exact `isSidebarOpen` boolean state and CSS width transition classes in `SideBarLayout.jsx`. |
| **Radix Select Change Handler** | Medium | 🟡 Medium | Form state (`formData.workType`, `assetId`) not updating on dropdown change. | Use explicit `onValueChange={(val) => handleSelectChange('workType', val)}` adapter functions. |
| **Switch State Synchronization** | Low | 🟢 Easy | Toggle switches failing to reflect state boolean (`machineReq`, `disconnectionRequired`). | Map `checked={formData.field}` and `onCheckedChange` directly. |
| **Severity Group Selection** | Low | 🟡 Medium | Severity selection button active colors not changing dynamically. | Style `shadcn Button` primitives conditionally based on `defectSeverity === level`. |
| **Engineering Stepper State** | Low | 🟡 Medium | Animation sequence breaking during form submission. | Do NOT alter `currentStep` `setTimeout` logic inside `handleSubmit`. Only wrap outer nodes with shadcn primitives. |
| **API Payload Compatibility** | Medium | 🟢 Easy | Payload missing keys due to component prop name mismatch. | Verify compiled `payload` object against backend spec prior to calling `submitMaintenanceTask`. |
| **Responsive Grid Overflow** | Low | 🟢 Easy | Horizontal scrollbar appearing on smaller viewports. | Maintain `w-full max-w-[1600px] mx-auto` and `overflow-x-hidden` containers. |

---

## 19. Validation Checklist

### Build Verification
- [ ] `npm run build` succeeds without syntax or Vite bundler errors.
- [ ] No missing imports or un-exported component references.
- [ ] No circular dependency warnings.

### Login Page Verification (Untouched)
- [ ] `/` route renders `LoginPage.jsx` without any modifications.
- [ ] Authentication form validation and API routing function as expected.
- [ ] Quick access department cards navigate to `/engineering`, `/st`, `/trd`.

### Operations Dashboard (`/dashboard`)
- [ ] `/dashboard` route loads successfully inside `SideBarLayout`.
- [ ] 4 KPI summary cards display correct values and left accent border colors.
- [ ] AI Integrated Railway Planner displays `STATUS: INFEASIBLE` badge and task pills.
- [ ] Corridor Availability Score displays circular 52.7 score gauge cleanly.
- [ ] Header search input, notifications toggle, and avatar display properly.
- [ ] Sidebar toggle expands and collapses navigation smoothly.

### Engineering Portal (`/engineering`)
- [ ] `/engineering` route loads inside `SideBarLayout`.
- [ ] Asset ID `shadcn Select` updates section ID automatically (`TRK-1049-A` $\rightarrow$ `SEC-ALPHA-NW`).
- [ ] Work Type `shadcn Select` allows selection.
- [ ] Defect Severity button group highlights selected severity.
- [ ] Date and time `shadcn Input` controls update state.
- [ ] Machine Required `shadcn Switch` toggles state correctly.
- [ ] Submitting form triggers `submitMaintenanceTask` API call and runs 5-step animated stepper sequence.
- [ ] Status `shadcn Alert` renders success banner upon completion.

### S&T Portal (`/st`)
- [ ] `/st` route loads inside `SideBarLayout`.
- [ ] Asset ID and Section ID `shadcn Input` fields update.
- [ ] Work Type `shadcn Select` functions cleanly.
- [ ] Disconnection Required `shadcn Switch` updates request summary.
- [ ] Submitting form calls API and updates status alert.
- [ ] System processing flow widget displays vertical steps.

### TRD Portal (`/trd`)
- [ ] `/trd` route loads inside `SideBarLayout`.
- [ ] Work Type `shadcn Select` and severity radio options work cleanly.
- [ ] Power Block Required and Tower Wagon Required `shadcn Switch` controls update summary panel.
- [ ] Submitting form calls API and displays status banner.
- [ ] TRD request summary and processing flow update dynamically.

### Responsive & Layout Verification
- [ ] Mobile viewports (<640px) display mobile navigation drawer cleanly without horizontal overflow.
- [ ] Tablet viewports (640px-1024px) collapse grids cleanly into 2 columns.
- [ ] Desktop viewports (>1280px) render full 12-column Bento grids.
- [ ] Custom warm brown and orange WebKit scrollbars remain active.

---

## 20. Definition of Done

The implementation task will be considered 100% complete when all of the following criteria are satisfied:

1. All non-login pages (`DashboardPage`, `EngineeringPage`, `STPage`, `TRDPage`) and layout shell (`SideBarLayout`) are refactored to use `shadcn/ui` primitives (`Select`, `Switch`, `Alert`, `Badge`, `Progress`, `Avatar`, `Input`, `Button`, `Card`).
2. Login page (`LoginPage.jsx`, `LoginForm.jsx`, `DepartmentCard.jsx`, `PasswordInput.jsx`) remains completely untouched.
3. Existing visual design, warm/dark color palettes (`#3B1F16`, `#F97316`, `#3A160A`, etc.), fonts, glassmorphism, and background patterns are preserved with zero visual regression.
4. All form controls, React state bindings, event handlers, and validation rules operate identically.
5. Integration with `src/services/api.js` (`submitMaintenanceTask`) and backend payload formats remains 100% operational.
6. All application routes (`/`, `/dashboard`, `/engineering`, `/st`, `/trd`) function seamlessly in `react-router-dom`.
7. Existing responsive grid behaviors and mobile drawer navigation work across all viewport sizes.
8. Specialized visualizations (Corridor circular score, 5-step workflow stepper, AI processing pipeline) remain fully functional.
9. `npm run build` executes cleanly with zero errors.
10. No unnecessary third-party packages or visual redesigns are introduced.

---
*IMPLEMENTATION.md created for Railway Block AI Frontend Modernization Plan.*
