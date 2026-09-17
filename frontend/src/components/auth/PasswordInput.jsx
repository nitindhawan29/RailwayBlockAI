import React, { useState } from 'react';
import { Lock, Eye, EyeOff } from 'lucide-react';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

/**
 * PasswordInput Component
 * Renders a password input using shadcn/ui Input & Label primitives with Lucide icons.
 */
const PasswordInput = ({ value, onChange, error, disabled = false }) => {
  const [showPassword, setShowPassword] = useState(false);

  const toggleVisibility = () => {
    setShowPassword((prev) => !prev);
  };

  return (
    <div className="space-y-1.5">
      <Label htmlFor="password">
        Password
      </Label>
      <div className="relative">
        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#1E3A8A]/60 z-10">
          <Lock className="h-5 w-5 text-[#1E3A8A]" />
        </div>
        
        <Input
          id="password"
          name="password"
          type={showPassword ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          disabled={disabled}
          error={error}
          placeholder="••••••••••••"
          className="pl-11 pr-11"
        />

        <button
          type="button"
          onClick={toggleVisibility}
          className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#1E3A8A]/70 hover:text-[#0F172A] focus:outline-none transition-colors z-10"
          title={showPassword ? 'Hide password' : 'Show password'}
          aria-label={showPassword ? 'Hide password' : 'Show password'}
        >
          {showPassword ? (
            <EyeOff className="h-5 w-5" />
          ) : (
            <Eye className="h-5 w-5" />
          )}
        </button>
      </div>
      {error && (
        <p className="text-xs font-medium text-red-600 flex items-center gap-1 mt-1">
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-red-600"></span>
          {error}
        </p>
      )}
    </div>
  );
};

export default PasswordInput;
