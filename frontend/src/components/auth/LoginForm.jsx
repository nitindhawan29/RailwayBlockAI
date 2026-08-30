import React, { useState } from 'react';
import { User, CheckCircle2, AlertCircle } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { Separator } from '../ui/separator';
import PasswordInput from './PasswordInput';
import DepartmentCard from './DepartmentCard';
import { departments } from '../../data/departments';

/**
 * LoginForm Component
 * Uses shadcn/ui primitives (Button, Input, Checkbox, Label, Separator) for authentication UI
 * combined with React state for frontend validation and success toast handling.
 */
const LoginForm = () => {
  // Controlled input states
  const [employeeId, setEmployeeId] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);

  // Error and Toast state
  const [errors, setErrors] = useState({});
  const [toastMessage, setToastMessage] = useState(null);
  const [departmentNotice, setDepartmentNotice] = useState(null);

  /**
   * Simple frontend validation for required input fields
   */
  const validateForm = () => {
    const newErrors = {};
    if (!employeeId.trim()) {
      newErrors.employeeId = 'Employee ID or Email is required';
    }
    if (!password) {
      newErrors.password = 'Password is required';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  /**
   * Form submission handler - prevents default action and shows success toast message
   */
  const handleSubmit = (e) => {
    e.preventDefault();
    setDepartmentNotice(null);

    if (validateForm()) {
      // Show frontend-only success message without connecting to backend
      setToastMessage({
        type: 'success',
        text: 'Login successful. Redirect functionality will be connected later.',
      });

      // Auto hide toast after 6 seconds
      setTimeout(() => {
        setToastMessage(null);
      }, 6000);
    }
  };

  /**
   * Click handler for frontend-only department quick access cards
   */
  const handleDepartmentClick = (dept) => {
    setDepartmentNotice(`Department '${dept.name} (${dept.code})' selected. Full department functionality will be connected in future releases.`);
    setTimeout(() => {
      setDepartmentNotice(null);
    }, 4000);
  };

  return (
    <div className="w-full max-w-md mx-auto">
      {/* Header section on Right side */}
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

      {/* Success Toast Notification */}
      {toastMessage && (
        <div className="mb-6 p-4 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 flex items-start gap-3 shadow-md animate-fadeIn">
          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-bold text-emerald-800">Authentication Success</p>
            <p className="text-xs text-emerald-700 mt-0.5">{toastMessage.text}</p>
          </div>
        </div>
      )}

      {/* Department Selection Info Notice */}
      {departmentNotice && (
        <div className="mb-6 p-3.5 rounded-xl bg-[#FFF8EE] border border-[#F4B942] text-[#3B1F16] flex items-center gap-3 shadow-sm">
          <AlertCircle className="h-4 w-4 text-[#F97316] shrink-0" />
          <p className="text-xs font-semibold">{departmentNotice}</p>
        </div>
      )}

      {/* Login Form using shadcn/ui components */}
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        {/* Employee ID / Email input with shadcn/ui Label & Input primitives */}
        <div className="space-y-1.5">
          <Label htmlFor="employeeId">
            Employee ID / Email
          </Label>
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
                if (errors.employeeId) setErrors((prev) => ({ ...prev, employeeId: null }));
              }}
              error={errors.employeeId}
              placeholder="e.g. EMP-98421 or user@railway.gov.in"
              className="pl-11"
            />
          </div>
          {errors.employeeId && (
            <p className="text-xs font-medium text-red-600 flex items-center gap-1 mt-1">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-red-600"></span>
              {errors.employeeId}
            </p>
          )}
        </div>

        {/* Password input component with shadcn Input & Label */}
        <PasswordInput
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (errors.password) setErrors((prev) => ({ ...prev, password: null }));
          }}
          error={errors.password}
        />

        {/* Remember me checkbox (shadcn Checkbox) and Forgot password link */}
        <div className="flex items-center justify-between pt-1 text-xs">
          <div className="flex items-center gap-2">
            <Checkbox
              id="remember"
              checked={rememberMe}
              onCheckedChange={(checked) => setRememberMe(!!checked)}
            />
            <Label htmlFor="remember" className="font-medium text-[#2B211E] hover:cursor-pointer normal-case tracking-normal text-xs">
              Remember me
            </Label>
          </div>

          <a
            href="#forgot-password"
            onClick={(e) => {
              e.preventDefault();
              alert("Password recovery service is disabled in frontend demonstration mode.");
            }}
            className="font-semibold text-[#EA580C] hover:text-[#3B1F16] hover:underline transition-colors"
          >
            Forgot password?
          </a>
        </div>

        {/* Large Orange Gradient Sign In Button (shadcn Button variant) */}
        <Button
          type="submit"
          className="w-full group"
        >
          <span>SIGN IN</span>
          <span className="inline-block transition-transform duration-200 group-hover:translate-x-1">→</span>
        </Button>
      </form>

      {/* Divider using shadcn Separator primitive */}
      <div className="relative my-7">
        <div className="absolute inset-0 flex items-center">
          <Separator className="w-full" />
        </div>
        <div className="relative flex justify-center text-[11px] font-extrabold tracking-wider uppercase">
          <span className="bg-[#FFF8EE] px-3 text-[#6B3418]/80">
            DEPARTMENT QUICK ACCESS
          </span>
        </div>
      </div>

      {/* Department Quick Access Cards rendered using .map() */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {departments.map((dept) => (
          <DepartmentCard
            key={dept.id}
            department={dept}
            onClick={handleDepartmentClick}
          />
        ))}
      </div>

      {/* Small Footer Text */}
      <div className="mt-8 text-center">
        <p className="text-[11px] font-medium text-[#6B3418]/70 tracking-wide">
          Secure Railway Operations • v1.0.0
        </p>
      </div>
    </div>
  );
};

export default LoginForm;
