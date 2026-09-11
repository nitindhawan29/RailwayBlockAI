import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { User, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Checkbox } from "../ui/checkbox";
import { Label } from "../ui/label";
import { Separator } from "../ui/separator";
import PasswordInput from "./PasswordInput";
import DepartmentCard from "./DepartmentCard";
import { departments } from "../../data/departments";
import { DEMO_ACCOUNTS } from "../../data/credentials";

import { loginUser } from "../../services/api";

const LoginForm = () => {
  const navigate = useNavigate();

  const [employeeId, setEmployeeId] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [selectedDepartment, setSelectedDepartment] = useState(null);

  const [errors, setErrors] = useState({});
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);

  const handleDepartmentSelect = (dept) => {
    setSelectedDepartment(dept);
    if (errors.department) {
      setErrors((prev) => ({ ...prev, department: null }));
    }
  };

  const validateForm = () => {
    const newErrors = {};
    if (!employeeId.trim())
      newErrors.employeeId = "Employee ID or Email is required";
    if (!password) newErrors.password = "Password is required";
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (validateForm()) {
      setIsAuthenticating(true);
      setToastMessage(null);

      const enteredEmail = employeeId.trim().toLowerCase();

      try {
        const response = await loginUser(enteredEmail, password);
        const user = response?.data?.user;

        if (user) {
          localStorage.setItem("user", JSON.stringify(user));
          
          let targetPath = "/dashboard";
          if (user.role === "DEPARTMENT_USER") {
            const deptLower = (user.department || "").toLowerCase();
            if (deptLower === "engineering") targetPath = "/engineering";
            else if (deptLower === "st") targetPath = "/st";
            else if (deptLower === "trd") targetPath = "/trd";
          } else if (selectedDepartment?.path) {
            targetPath = selectedDepartment.path;
          }

          setToastMessage({
            type: "success",
            text: `Welcome back, ${user.name} (${user.role})! Redirecting...`,
          });

          setTimeout(() => {
            navigate(targetPath, { state: { user, department: selectedDepartment } });
          }, 600);
        } else {
          throw new Error("Invalid response format from server");
        }
      } catch (error) {
        console.error("Authentication error:", error);
        const errMsg =
          error?.response?.data?.message || "Invalid email or password";
        setToastMessage({
          type: "error",
          text: errMsg,
        });
      } finally {
        setIsAuthenticating(false);
      }
    }
  };

  return (
    <div className="w-full max-w-md mx-auto">
      <div className="mb-7 text-center lg:text-left">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#6B3418]/10 border border-[#6B3418]/20 text-[#6B3418] text-xs font-bold tracking-wide uppercase mb-3">
          <span className="w-2 h-2 rounded-full bg-[#F97316] animate-pulse"></span>
          Railway Block Management
        </div>
        <h2 className="text-2xl sm:text-3xl font-extrabold text-[#3B1F16] tracking-tight">
          Welcome to Railway Block AI
        </h2>
        <p className="text-sm font-medium text-[#6B3418]/80 mt-1">
          Intelligent Maintenance. Optimized Operations.
        </p>
      </div>

      {/* Dynamic Toast Notification for Success or Error */}
      {toastMessage && (
        <div
          className={`mb-6 p-4 rounded-xl border flex items-start gap-3 shadow-md ${toastMessage.type === "success" ? "bg-emerald-50 border-emerald-300 text-emerald-900" : "bg-red-50 border-red-300 text-red-900"}`}
        >
          {toastMessage.type === "success" ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
          )}
          <div className="flex-1">
            <p
              className={`text-sm font-bold ${toastMessage.type === "success" ? "text-emerald-800" : "text-red-800"}`}
            >
              {toastMessage.type === "success"
                ? "Access Granted"
                : "Authentication Failed"}
            </p>
            <p
              className={`text-xs mt-0.5 ${toastMessage.type === "success" ? "text-emerald-700" : "text-red-700"}`}
            >
              {toastMessage.text}
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="employeeId">Employee ID / Email</Label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#6B3418]/60 z-10">
              <User className="h-5 w-5 text-[#6B3418]" />
            </div>
            <Input
              id="employeeId"
              name="employeeId"
              type="text"
              value={employeeId}
              onChange={(e) => {
                setEmployeeId(e.target.value);
                if (errors.employeeId)
                  setErrors((prev) => ({ ...prev, employeeId: null }));
              }}
              error={errors.employeeId}
              placeholder="e.g. EMP-98421"
              className="pl-11 bg-white"
              disabled={isAuthenticating}
            />
          </div>
          {errors.employeeId && (
            <p className="text-xs font-medium text-red-600">
              {errors.employeeId}
            </p>
          )}
        </div>

        <PasswordInput
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (errors.password)
              setErrors((prev) => ({ ...prev, password: null }));
          }}
          error={errors.password}
          disabled={isAuthenticating}
        />

        <div className="flex items-center justify-between pt-1 text-xs">
          <div className="flex items-center gap-2">
            <Checkbox
              id="remember"
              checked={rememberMe}
              onCheckedChange={(checked) => setRememberMe(!!checked)}
              disabled={isAuthenticating}
            />
            <Label
              htmlFor="remember"
              className="font-medium text-[#2B211E] cursor-pointer text-xs"
            >
              Remember me
            </Label>
          </div>
          <a
            href="#"
            onClick={(e) => e.preventDefault()}
            className="font-semibold text-[#EA580C] hover:text-[#3B1F16] transition-colors"
          >
            Forgot password?
          </a>
        </div>

        <Button
          type="submit"
          className="w-full group bg-[#EA580C] hover:bg-[#C2410C] text-white"
          disabled={isAuthenticating}
        >
          <span>
            {isAuthenticating ? "VERIFYING CREDENTIALS..." : "SIGN IN"}
          </span>
          {!isAuthenticating && (
            <span className="inline-block transition-transform duration-200 group-hover:translate-x-1">
              →
            </span>
          )}
        </Button>
      </form>

      <div className="relative my-7">
        <div className="absolute inset-0 flex items-center">
          <Separator className="w-full" />
        </div>
        <div className="relative flex justify-center text-[11px] font-extrabold tracking-wider uppercase">
          <span className="bg-[#FFF8EE] px-3 text-[#6B3418]/80">
            DEPARTMENT ACCESS
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {departments.map((dept) => (
          <DepartmentCard
            key={dept.id}
            department={dept}
            isSelected={selectedDepartment?.id === dept.id}
            onClick={handleDepartmentSelect}
          />
        ))}
      </div>
      {errors.department && (
        <p className="text-xs font-medium text-red-600 mt-2 text-center">
          {errors.department}
        </p>
      )}

      <div className="mt-8 text-center">
        <p className="text-[11px] font-medium text-[#6B3418]/70 tracking-wide">
          Secure Railway Operations • v1.0.0
        </p>
      </div>
    </div>
  );
};

export default LoginForm;
