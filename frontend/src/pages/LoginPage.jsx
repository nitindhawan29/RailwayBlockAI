import React from 'react';

import LoginForm from '../components/auth/LoginForm';

/**
 * LoginPage Component
 * Responsive split-screen login page for Railway Block AI:
 * - Left Side (~50% desktop): Deep brown background (#3B1F16) with CSS railway track visuals,
 *   golden yellow/orange highlights, system status card, and operational footer.
 * - Right Side (~50% desktop): Warm cream background (#FFF8EE) with centered login form & department quick access.
 */
const LoginPage = () => {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-[#FFF8EE] font-sans overflow-x-hidden">



      {/* ========================================================================= */}
      {/* RIGHT SIDE: Login Form Container (Centered Form on Desktop & Mobile)     */}
      {/* ========================================================================= */}
      <div className="w-full lg:w-1/2 bg-[#FFF8EE] flex flex-col justify-between p-6 sm:p-10 lg:p-12 min-h-screen bg-warm-pattern">

        {/* Compact header for mobile view when left panel is hidden */}
        <div className="lg:hidden flex items-center justify-between pb-6 mb-4 border-b border-[#6B3418]/15">
          <div className="flex items-center gap-2.5">

            <div>
              <h1 className="text-base font-extrabold text-[#3B1F16] leading-none">
                RAILWAY BLOCK AI
              </h1>
              <p className="text-[10px] font-semibold text-[#6B3418] mt-1">
                Next-Generation Intelligence
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#6B3418]/10 text-[#6B3418] text-[10px] font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            v1.0.0
          </div>
        </div>

        {/* Form Container vertically & horizontally centered */}
        <div className="my-auto py-4 flex flex-col items-center justify-center">
          <LoginForm />
        </div>

        {/* Small Mobile Footer */}
        <div className="lg:hidden pt-4 mt-4 border-t border-[#6B3418]/10 text-center">
          <p className="text-[10px] font-bold text-[#6B3418]/60 tracking-wider uppercase">
            OPERATIONAL EXCELLENCE • AI-POWERED OPERATIONS
          </p>
        </div>
      </div>

    </div>
  );
};

export default LoginPage;
