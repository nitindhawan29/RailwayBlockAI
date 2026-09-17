# Comprehensive Frontend Project Structure & Architecture Guide

This document provides a detailed, file-by-file analysis of the **Railway Block AI** React frontend codebase. It breaks down the folder hierarchy, component relationships, state management, UI component primitives, data flow, and external dependencies based directly on the actual project source code.

---

# 1. Complete Project Folder Structure

Below is the directory tree of the `frontend/` codebase:

```text
frontend/
├── node_modules/               (Third-party installed packages)
├── src/                        (Source code for the application)
│   ├── components/             (Reusable UI & feature-specific React components)
│   │   ├── auth/               (Authentication feature components)
│   │   │   ├── DepartmentCard.jsx
│   │   │   ├── LoginForm.jsx
│   │   │   └── PasswordInput.jsx
│   │   └── ui/                 (Design system & shadcn/ui base primitives)
│   │       ├── button.jsx
│   │       ├── card.jsx
│   │       ├── checkbox.jsx
│   │       ├── input.jsx
│   │       ├── label.jsx
│   │       └── separator.jsx
│   ├── data/                   (Static mock data and dataset definitions)
│   │   └── departments.js
│   ├── lib/                    (Helper functions and utility modules)
│   │   └── utils.js
│   ├── pages/                  (Full page view components)
│   │   └── LoginPage.jsx
│   ├── App.jsx                 (Root application component)
│   ├── index.css               (Global Tailwind CSS styles & utilities)
│   └── main.jsx                (React application entry point)
├── components.json             (shadcn/ui configuration file)
├── index.html                  (Single Page App HTML template)
├── package.json                (Project metadata and dependency list)
├── postcss.config.js           (PostCSS configuration for Tailwind)
├── tailwind.config.js          (Tailwind CSS styling configuration)
└── vite.config.js              (Vite build tool configuration)
```

## Detailed Breakdown of Folder Roles

### 1. `src/` (Source Folder)
* **Why it exists:** Isolates application source code from configuration files (`vite.config.js`, `tailwind.config.js`) and dependencies (`node_modules/`).
* **Grouping rationale:** Standard convention in modern JavaScript/React projects so build tools process only code inside `src/`.
* **Problem solved:** Prevents tooling confusion and keeps project scripts clean.

### 2. `src/components/` (Components Folder)
* **Why it exists:** Houses reusable React UI building blocks that accept props and produce visual interface units.
* **Grouping rationale:** Keeps visual presentation elements separate from data sources, application routes, and root configs.
* **Problem solved:** Stops UI code duplication and allows developers to re-use UI blocks across multiple views.

### 3. `src/components/auth/` (Auth Domain Folder)
* **Why it exists:** Groups UI components specifically built for authentication (login form, password field, department selector).
* **Grouping rationale:** Keeps feature-specific components together so authentication code is self-contained.
* **Problem solved:** Prevents component pollution in the main components folder.

### 4. `src/components/ui/` (UI Primitives Folder)
* **Why it exists:** Contains low-level design primitives (`Button`, `Input`, `Card`, `Label`, `Checkbox`, `Separator`) inspired by shadcn/ui.
* **Grouping rationale:** Base design elements have no business logic tied to Railway Block AI and can be used across any feature.
* **Problem solved:** Ensures consistent branding, accessibility, and styling across the entire website.

### 5. `src/data/` (Data Store Folder)
* **Why it exists:** Holds static data arrays, configuration objects, and domain datasets.
* **Grouping rationale:** Keeps raw domain data separate from presentation logic (`JSX`).
* **Problem solved:** Avoids cluttering JSX components with hardcoded mock objects.

### 6. `src/lib/` (Library / Utilities Folder)
* **Why it exists:** Houses helper functions, utility modules, and configuration formatters.
* **Grouping rationale:** Utility logic (like class name merging) is stateless and used across many components.
* **Problem solved:** Eliminates repeated helper code across multiple files.

### 7. `src/pages/` (Pages Folder)
* **Why it exists:** Holds full-screen view components representing individual routes or application screens.
* **Grouping rationale:** Separates screen layout orchestration from individual UI widget definitions.
* **Problem solved:** Prevents giant monolithic files where layout, routing, and component details are mixed together.

---

# 2. Components Folder Explanation

The `src/components/` directory is the core visual module of the frontend.

## Difference Between `auth/` and `ui/`

| Aspect | `src/components/auth/` | `src/components/ui/` |
| :--- | :--- | :--- |
| **Category** | Domain-Specific Feature Components | Generic Design System Primitives |
| **Business Logic** | Tailored specifically to Railway Block AI login | Standard HTML element wrappers without business logic |
| **Examples** | `LoginForm.jsx`, `DepartmentCard.jsx` | `button.jsx`, `input.jsx`, `card.jsx` |
| **Reusability** | Used specifically on authentication views | Used anywhere in the app (Dashboards, Modals, Forms) |
| **Dependencies** | Imports `src/components/ui/` primitives & data | Imports Radix UI primitives & `src/lib/utils.js` |

---

## Detailed Component Analysis

### 1. `src/components/auth/LoginForm.jsx`

#### Purpose
Main authentication form controller. Handles employee credential entry, validation errors, remember-me options, toast feedback, and quick department selection.

#### What does it render?
* Form heading and badge ("Railway Block Management").
* Employee ID / Email input with user icon.
* Password input via `<PasswordInput />`.
* "Remember me" checkbox and "Forgot password?" link.
* Sign In submit button.
* Section divider ("DEPARTMENT QUICK ACCESS").
* Grid of department quick access cards (`Engineering`, `S&T`, `TRD`).
* Success toast notification banner on submission.

#### Imports

| Import | Source | Why it is needed |
| :--- | :--- | :--- |
| `React, { useState }` | `react` | Used for component creation and managing state (`employeeId`, `password`, `errors`, etc.) |
| `User, CheckCircle2, AlertCircle` | `lucide-react` | Icons for employee input, success toast, and department warning badge |
| `Button` | `../ui/button` | Base button primitive used for the "SIGN IN" form submission |
| `Input` | `../ui/input` | Base input primitive for the Employee ID field |
| `Checkbox` | `../ui/checkbox` | Base primitive for the "Remember me" option |
| `Label` | `../ui/label` | Base accessible label primitive for form controls |
| `Separator` | `../ui/separator` | Base horizontal divider line before department selection |
| `PasswordInput` | `./PasswordInput` | Sub-component handling password input and eye toggle |
| `DepartmentCard` | `./DepartmentCard` | Sub-component rendering individual department cards |
| `departments` | `../../data/departments` | Mock dataset array of railway departments |

#### Props
**No props.** (Self-contained form controller).

#### State

| State | Type | Why it exists |
| :--- | :--- | :--- |
| `employeeId` | `string` | Controlled value for Employee ID / Email input field |
| `password` | `string` | Controlled value for Password input field |
| `rememberMe` | `boolean` | Checkbox toggle state for retaining login session |
| `errors` | `object` | Holds field-specific validation error messages (`employeeId`, `password`) |
| `toastMessage` | `object \| null` | Controls display of success notification banner |
| `departmentNotice` | `string \| null` | Controls display of department selection notice banner |

#### Exports
* `export default LoginForm`: Exported as the default component export for inclusion in `LoginPage.jsx`.

#### Component Relationships
* **Imported by:** `src/pages/LoginPage.jsx`
* **Imports:** `PasswordInput`, `DepartmentCard`, `Button`, `Input`, `Checkbox`, `Label`, `Separator`, `departments`
* **Data Flow:** Manages state internally and passes `password`, `value`, and `onChange` to `PasswordInput`. Maps over `departments` array and passes each `department` object and `handleDepartmentClick` callback to `DepartmentCard`.

---

### 2. `src/components/auth/PasswordInput.jsx`

#### Purpose
Renders a secure password input field with a toggleable eye icon to switch between hidden (`••••••••`) and visible plain-text view.

#### What does it render?
* `<Label>` with text "Password".
* Container div with a lock icon on the left.
* `<Input>` primitive with dynamic type (`password` or `text`).
* Interactive eye button (`Eye` / `EyeOff` from `lucide-react`) on the right.
* Red validation error text when `error` prop is present.

#### Imports

| Import | Source | Why it is needed |
| :--- | :--- | :--- |
| `React, { useState }` | `react` | Used for component structure and toggle state |
| `Lock, Eye, EyeOff` | `lucide-react` | Icons representing lock security, show password, and hide password |
| `Input` | `../ui/input` | Base text input primitive |
| `Label` | `../ui/label` | Base label primitive for accessibility |

#### Props

| Prop | Type | Purpose |
| :--- | :--- | :--- |
| `value` | `string` | Current password text string |
| `onChange` | `function` | Handler function triggered when input content changes |
| `error` | `string` | Error message string to render below the field if validation fails |
| `disabled` | `boolean` | Disables field interaction when set to `true` (default `false`) |

#### State

| State | Type | Why it exists |
| :--- | :--- | :--- |
| `showPassword` | `boolean` | Toggles input type between `'password'` (`false`) and `'text'` (`true`) |

#### Exports
* `export default PasswordInput`: Exported as default component export.

#### Component Relationships
* **Imported by:** `src/components/auth/LoginForm.jsx`
* **Imports:** `Input`, `Label`
* **Data Flow:** Receives `value` and `onChange` from `LoginForm.jsx` (controlled component pattern).

---

### 3. `src/components/auth/DepartmentCard.jsx`

#### Purpose
Displays a quick access card for an individual Railway department (`Engineering`, `S&T`, `TRD`) with dynamic icons, descriptions, and hover styling.

#### What does it render?
* `<Card>` root with hover gradient border animation.
* Header section with dynamic Lucide icon (`Wrench`, `Radio`, or `Zap`), department name, and department code badge (`ENG`, `S&T`, `TRD`).
* Card description showing department responsibilities.
* Card footer displaying "Quick Access" with an arrow icon.

#### Imports

| Import | Source | Why it is needed |
| :--- | :--- | :--- |
| `React` | `react` | React component runtime |
| `Wrench, Radio, Zap, ArrowUpRight` | `lucide-react` | Dynamic department icons and quick access arrow icon |
| `Card, CardHeader, CardTitle, CardDescription, CardContent` | `../ui/card` | Base card primitives for structured layout |

#### Props

| Prop | Type | Purpose |
| :--- | :--- | :--- |
| `department` | `object` | Department dataset object containing `name`, `code`, `description`, `iconName` |
| `onClick` | `function` | Callback function triggered when user clicks the department card |

#### State
**No state.** (Pure presentational component).

#### Exports
* `export default DepartmentCard`: Exported as default component export.

#### Component Relationships
* **Imported by:** `src/components/auth/LoginForm.jsx`
* **Imports:** `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent` from `../ui/card`
* **Data Flow:** Receives department details and `onClick` handler from `LoginForm.jsx`.

---

### 4. `src/components/ui/button.jsx`

#### Purpose
Customizable base button primitive built with Class Variance Authority (`cva`) for multi-variant styling.

#### What does it render?
HTML `<button>` element or Radix `<Slot>` with variant-specific Tailwind classes (`default`, `outline`, `secondary`, `ghost`, `link`, etc.).

#### Imports

| Import | Source | Why it is needed |
| :--- | :--- | :--- |
| `* as React` | `react` | React runtime & `forwardRef` |
| `Slot` | `@radix-ui/react-slot` | Enables `asChild` prop pattern to merge props onto custom child elements |
| `cva` | `class-variance-authority` | Generates CSS variant utility functions for buttons |
| `cn` | `../../lib/utils` | Merges class names safely |

#### Props

| Prop | Type | Purpose |
| :--- | :--- | :--- |
| `className` | `string` | Additional custom Tailwind classes |
| `variant` | `string` | Button style (`default`, `outline`, `secondary`, `ghost`, `link`) |
| `size` | `string` | Button size (`default`, `sm`, `lg`, `icon`) |
| `asChild` | `boolean` | If true, renders child component while inheriting button styles |

#### State
**No state.**

#### Exports
* `export { Button, buttonVariants }`

---

### 5. `src/components/ui/card.jsx`

#### Purpose
Set of layout primitives (`Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`) for container displays.

#### What does it render?
Container `<div>` elements and `<h3>`/`<p>` tags styled with borders, padding, and subtle shadows.

#### Imports

| Import | Source | Why it is needed |
| :--- | :--- | :--- |
| `* as React` | `react` | React runtime & `forwardRef` |
| `cn` | `../../lib/utils` | Utility for conditional class merging |

#### Props
Standard HTML div props + `className`.

#### State
**No state.**

#### Exports
* `export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent }`

---

### 6. `src/components/ui/checkbox.jsx`

#### Purpose
Accessible custom checkbox built on Radix UI's Checkbox Primitive.

#### What does it render?
Radix `<CheckboxPrimitive.Root>` with check icon indicator (`lucide-react`).

#### Imports

| Import | Source | Why it is needed |
| :--- | :--- | :--- |
| `* as React` | `react` | React runtime |
| `* as CheckboxPrimitive` | `@radix-ui/react-checkbox` | Accessible unstyled checkbox core |
| `Check` | `lucide-react` | Checkmark icon inside active state |
| `cn` | `../../lib/utils` | Class merger |

#### Props
Inherits Radix Checkbox props (`checked`, `onCheckedChange`, `disabled`, `className`).

#### State
**No state.** (Controlled by Radix UI primitive & parent state).

#### Exports
* `export { Checkbox }`

---

### 7. `src/components/ui/input.jsx`

#### Purpose
Base styled text input primitive supporting normal and error states.

#### What does it render?
HTML `<input>` element with warm border colors, focus rings, and red error outline support.

#### Imports

| Import | Source | Why it is needed |
| :--- | :--- | :--- |
| `* as React` | `react` | React runtime & `forwardRef` |
| `cn` | `../../lib/utils` | Class merger for conditional error styles |

#### Props

| Prop | Type | Purpose |
| :--- | :--- | :--- |
| `type` | `string` | HTML input type (`text`, `password`, etc.) |
| `error` | `string/boolean` | When present, applies red border styles |
| `className` | `string` | Custom extra styling classes |

#### State
**No state.**

#### Exports
* `export { Input }`

---

### 8. `src/components/ui/label.jsx`

#### Purpose
Accessible label primitive built on Radix UI Label Primitive.

#### What does it render?
Radix `<LabelPrimitive.Root>` element formatted in uppercase font tracking.

#### Imports

| Import | Source | Why it is needed |
| :--- | :--- | :--- |
| `* as React` | `react` | React runtime |
| `* as LabelPrimitive` | `@radix-ui/react-label` | Radix primitive ensuring proper accessibility bindings |
| `cva` | `class-variance-authority` | Generates label variant styles |
| `cn` | `../../lib/utils` | Class merger |

#### Props
Radix label props + `htmlFor`, `className`.

#### State
**No state.**

#### Exports
* `export { Label }`

---

### 9. `src/components/ui/separator.jsx`

#### Purpose
Accessible horizontal or vertical divider line built on Radix UI Separator Primitive.

#### What does it render?
`<SeparatorPrimitive.Root>` div with height of `1px` (horizontal) or width of `1px` (vertical).

#### Imports

| Import | Source | Why it is needed |
| :--- | :--- | :--- |
| `* as React` | `react` | React runtime |
| `* as SeparatorPrimitive` | `@radix-ui/react-separator` | Accessible line primitive |
| `cn` | `../../lib/utils` | Class merger |

#### Props
`orientation` (`"horizontal"` or `"vertical"`), `decorative`, `className`.

#### State
**No state.**

#### Exports
* `export { Separator }`

---

# 3. Auth Components

The `src/components/auth/` folder contains components dedicated to authentication:

1. `LoginForm.jsx`: Acts as the main container for authentication inputs and quick access actions.
2. `PasswordInput.jsx`: Specialized input handling password visibility toggling.
3. `DepartmentCard.jsx`: Interactive card allowing quick department selection.

## Why are these in `components/auth/`?
Putting these components inside `components/auth/` groups all authentication-related code into a single directory. If authentication requirements change in the future, all relevant code is stored in one recognizable location rather than scattered across the project.

---

# 4. UI Components

The `src/components/ui/` folder contains foundational UI primitives:

* `button.jsx`
* `card.jsx`
* `checkbox.jsx`
* `input.jsx`
* `label.jsx`
* `separator.jsx`

## Origin & Creation Method
These primitives are based on the **shadcn/ui** design system architecture. They utilize **Radix UI** unstyled accessible primitives under the hood combined with Tailwind CSS styling and `class-variance-authority` (`cva`).

## Usage by Custom Components

```mermaid
graph TD
    LoginForm -->|uses| Button
    LoginForm -->|uses| Input
    LoginForm -->|uses| Checkbox
    LoginForm -->|uses| Label
    LoginForm -->|uses| Separator
    PasswordInput -->|uses| Input
    PasswordInput -->|uses| Label
    DepartmentCard -->|uses| Card
```

## Why Use Reusable UI Components?
* **Consistency:** All buttons, inputs, and cards share identical styling, focus states, and radii across the app.
* **Maintainability:** Modifying primary colors or border radii in `button.jsx` instantly updates all buttons across the application.
* **Accessibility:** Radix UI primitives automatically handle keyboard navigation, ARIA attributes, and focus management.

---

# 5. Pages Folder

## Why do we need `src/pages/`?
While `components/` holds smaller widgets, `pages/` holds full-screen views. `src/pages/LoginPage.jsx` is classified as a **Page** because it manages screen-wide layout orchestration (the 50/50 desktop split layout, background patterns, left-side visual panel, and right-side form positioning).

## Analysis of `src/pages/LoginPage.jsx`
* **What makes it a page?** It spans the full viewport (`min-h-screen w-full`), sets up layout columns, renders decorative background SVG graphics, and composes `<LoginForm />`.
* **Component Composition:** Instead of cluttering `LoginPage.jsx` with input state handling, validation, and button logic, it imports `<LoginForm />` and places it inside a centered grid container.
* **Why not put `LoginPage.jsx` inside `components/`?** Placing screens in `src/pages/` provides a clear structure that maps directly to routes when adding router tools like React Router.

---

# 6. Data Folder

## Analysis of `src/data/departments.js`

### What Data it Contains
`departments.js` exports an array of department specifications for Railway Block AI:

```javascript
export const departments = [
  { id: "engineering", code: "ENG", name: "Engineering", ... },
  { id: "st", code: "S&T", name: "S&T", ... },
  { id: "trd", code: "TRD", name: "TRD", ... }
];
```

### Why Data is Stored Separately
Storing department definitions in a data module keeps JSX code clean and decoupled. If department descriptions change or new departments are added, changes are made in `departments.js` without touching UI render logic.

### Array `.map()` Usage in `LoginForm.jsx`
In `LoginForm.jsx`, the array is mapped over to render individual department cards dynamically:

```jsx
<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
  {departments.map((dept) => (
    <DepartmentCard
      key={dept.id}
      department={dept}
      onClick={handleDepartmentClick}
    />
  ))}
</div>
```

---

# 7. Lib Folder

## Analysis of `src/lib/utils.js`

```javascript
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
```

### Why this helper file exists
This file provides utility functions shared across the codebase.

### Explanation of the `cn()` Function
The `cn()` function combines two tools:
1. `clsx`: Handles conditional class join operations (e.g. `clsx("btn", isHovered && "hover")`).
2. `tailwind-merge`: Resolves Tailwind class conflicts intelligently (e.g. `twMerge("px-2 py-1", "p-4")` correctly outputs `"p-4"` without class duplication).

---

# 8. Main Application Flow

Below is the execution flow from application startup to individual sub-components:

```text
index.html (HTML host file with <div id="root">)
   │
   ▼
src/main.jsx (Mounts React root into DOM element)
   │
   ▼
src/App.jsx (Renders root layout shell)
   │
   ▼
src/pages/LoginPage.jsx (Orchestrates split screen & background graphics)
   │
   ├── [Left Panel] Visual status indicators & Railway branding
   │
   └── [Right Panel] Renders <LoginForm />
         │
         ├── <PasswordInput /> (Password field + Eye toggle)
         │
         ├── <DepartmentCard /> (Rendered x3 via departments.map())
         │     └── Data source: src/data/departments.js
         │
         └── UI Primitives (Button, Input, Checkbox, Label, Separator)
               └── Utility helper: src/lib/utils.js (cn function)
```

---

# 9. Import Relationship Diagram

Below is the dependency map showing how files import each other across the codebase:

```text
main.jsx
  ├── App.jsx
  │    └── pages/LoginPage.jsx
  │         ├── lucide-react
  │         └── components/auth/LoginForm.jsx
  │              ├── lucide-react
  │              ├── components/auth/PasswordInput.jsx
  │              │    ├── lucide-react
  │              │    ├── components/ui/input.jsx ───> lib/utils.js
  │              │    └── components/ui/label.jsx ───> lib/utils.js
  │              ├── components/auth/DepartmentCard.jsx
  │              │    ├── lucide-react
  │              │    └── components/ui/card.jsx ───> lib/utils.js
  │              ├── data/departments.js
  │              ├── components/ui/button.jsx ───────> lib/utils.js
  │              ├── components/ui/checkbox.jsx ─────> lib/utils.js
  │              └── components/ui/separator.jsx ────> lib/utils.js
  └── index.css
```

---

# 10. Why We Need Multiple Folders

## Comparison: Bad Flat Structure vs Organized Structure

### Flat Structure (Bad Practice)
```text
src/
├── App.jsx
├── Button.jsx
├── Card.jsx
├── DepartmentCard.jsx
├── Input.jsx
├── LoginForm.jsx
├── LoginPage.jsx
├── PasswordInput.jsx
├── departments.js
└── utils.js
```
* **Problems:** Flat structures become chaotic as projects grow. Finding specific files becomes difficult, and responsibilities get blurred.

### Organized Structure (Current Best Practice)
```text
src/
├── components/
│   ├── auth/
│   └── ui/
├── data/
├── lib/
└── pages/
```

## Key Benefits of Organized Structure
1. **Better Organization:** Logical grouping based on responsibility.
2. **Faster Navigation:** Developers can locate files quickly.
3. **Reusability:** Clear separation between general UI primitives and specific feature code.
4. **Separation of Concerns:** Data, logic, presentational components, and pages remain decoupled.
5. **Scalability:** New features (e.g. `components/dashboard/`) can be added without creating clutter.

---

# 11. Custom Components vs shadcn Components

| Feature | Custom Project Component | shadcn/UI Base Component |
| :--- | :--- | :--- |
| **Examples** | `LoginForm`, `DepartmentCard`, `PasswordInput` | `Button`, `Input`, `Card`, `Checkbox`, `Label` |
| **Location** | `src/components/auth/` | `src/components/ui/` |
| **Purpose** | High-level business & feature logic | Low-level styled element wrappers |
| **Data Scope** | Railway Block AI specific | Completely generic & domain-agnostic |
| **State** | Holds form state, validation, notices | Stateless or primitive-controlled |
| **Reusability** | Specific to authentication screens | Reusable across any feature view |

---

# 12. External Libraries

Below are the dependencies listed in `package.json` and used across the codebase:

| Library | Type | Where Used | Why It Is Needed |
| :--- | :--- | :--- | :--- |
| `react` | Dependency | Entire project | Core UI framework for component building & state management |
| `react-dom` | Dependency | `src/main.jsx` | Renders React component tree into the browser DOM |
| `lucide-react` | Dependency | `LoginPage`, `LoginForm`, `PasswordInput`, `DepartmentCard`, `checkbox` | Clean SVG icon library for visual indicators and buttons |
| `@radix-ui/react-checkbox` | Dependency | `src/components/ui/checkbox.jsx` | Unstyled accessible checkbox core component |
| `@radix-ui/react-label` | Dependency | `src/components/ui/label.jsx` | Unstyled accessible form label primitive |
| `@radix-ui/react-separator` | Dependency | `src/components/ui/separator.jsx` | Accessible horizontal/vertical separator primitive |
| `@radix-ui/react-slot` | Dependency | `src/components/ui/button.jsx` | Enables the `asChild` composition pattern |
| `class-variance-authority` | Dependency | `button.jsx`, `label.jsx` | Manages variant-based component styles cleanly |
| `clsx` | Dependency | `src/lib/utils.js` | Utility for conditionally joining CSS class strings |
| `tailwind-merge` | Dependency | `src/lib/utils.js` | Safely merges Tailwind CSS classes without specificity conflicts |
| `tailwindcss` | DevDependency | `index.css`, components | Utility-first CSS framework for styling |
| `vite` | DevDependency | `package.json` scripts | Fast development server and build tool |

---

# 13. Beginner Summary

To summarize the architecture of the **Railway Block AI** frontend:

1. **`main.jsx`** starts the app and renders **`App.jsx`**.
2. **`App.jsx`** loads the full-screen view **`LoginPage.jsx`**.
3. **`LoginPage.jsx`** creates a responsive split layout with a visual branding panel on the left and a form container on the right.
4. Inside the right panel, **`LoginForm.jsx`** handles user interactions, validation state, and notifications.
5. **`LoginForm.jsx`** delegates password handling to **`PasswordInput.jsx`** and renders department choices using **`DepartmentCard.jsx`** mapped from **`src/data/departments.js`**.
6. Both forms and cards build their visual UI using low-level, reusable components from **`src/components/ui/`** (`Button`, `Input`, `Card`, `Checkbox`, `Label`, `Separator`).
7. Style class merging is managed by **`src/lib/utils.js`**, ensuring consistent design patterns across the app.
