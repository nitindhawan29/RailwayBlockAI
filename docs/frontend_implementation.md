# Railway Block AI - Frontend Architecture & Implementation Plan

## 1. `shadcn/ui` Component Integration

The Login Page implementation now incorporates official **`shadcn/ui`** UI primitives configured under `components.json` and residing inside `frontend/src/components/ui/`.

### Directly Imported `shadcn/ui` Components

| Component | Primitive File | Import Statement | Component Where Used | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **`Button`** | `src/components/ui/button.jsx` | `import { Button } from '../ui/button';` | `LoginForm.jsx` | Renders the primary orange gradient Sign In button with CVA variants. |
| **`Input`** | `src/components/ui/input.jsx` | `import { Input } from '../ui/input';` | `LoginForm.jsx`, `PasswordInput.jsx` | Form control for Employee ID / Email & Password fields. |
| **`Checkbox`** | `src/components/ui/checkbox.jsx` | `import { Checkbox } from '../ui/checkbox';` | `LoginForm.jsx` | Radix Checkbox primitive for the "Remember me" option. |
| **`Label`** | `src/components/ui/label.jsx` | `import { Label } from '../ui/label';` | `LoginForm.jsx`, `PasswordInput.jsx` | Radix Label primitive for form field labels with Railway brown text. |
| **`Card`** | `src/components/ui/card.jsx` | `import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../ui/card';` | `DepartmentCard.jsx` | Card layout primitive for Engineering, S&T, and TRD department cards. |
| **`Separator`** | `src/components/ui/separator.jsx` | `import { Separator } from '../ui/separator';` | `LoginForm.jsx` | Radix Separator primitive dividing the form from Department Quick Access. |

---

## 2. Updated Architecture Diagram

```
LoginPage.jsx
    │
    ├── Left Branding Section (CSS Railway Pattern + Status Indicator)
    │
    └── LoginForm.jsx
            │
            ├── Label       ← src/components/ui/label.jsx
            ├── Input       ← src/components/ui/input.jsx
            │
            ├── PasswordInput.jsx
            │       ├── Label ← src/components/ui/label.jsx
            │       └── Input ← src/components/ui/input.jsx
            │
            ├── Checkbox    ← src/components/ui/checkbox.jsx
            ├── Button      ← src/components/ui/button.jsx
            ├── Separator   ← src/components/ui/separator.jsx
            │
            └── departments.map()
                    │
                    ▼
             DepartmentCard.jsx
                    │
                    └── Card (CardHeader, CardTitle, CardDescription, CardContent) ← src/components/ui/card.jsx
```

---

## 3. Data Flow Architecture

### A. Form Input & Validation Data Flow
```
User Typing
    ↓
React State (employeeId, password, rememberMe)
    ↓
shadcn Input & PasswordInput (Controlled)
    ↓
Form Submission (onSubmit e.preventDefault())
    ↓
Validation Check (check for empty strings)
    ↓
[If Invalid] → Render inline red error text
[If Valid]   → Render frontend success toast ("Login successful. Redirect functionality will be connected later.")
```

### B. Department Cards Data Flow
```
src/data/departments.js (Array of objects)
    ↓
Imported into LoginForm.jsx
    ↓
departments.map((dept) => <DepartmentCard key={dept.id} department={dept} />)
    ↓
DepartmentCard.jsx uses shadcn Card primitives
    ↓
Renders Lucide Icon, Code Badge, Title, Description, and Hover Accent
```

---

## 4. Confirmation of Scope

The codebase is **strictly frontend-only**:
- ❌ **No Backend code**
- ❌ **No Database code**
- ❌ **No API calls**
- ❌ **No FastAPI services**
- ❌ **No Real Authentication**
