import React from 'react';
import LoginForm from '../components/auth/LoginForm';
import loginBg from '../../images/login-page.jpg';

/**
 * LoginPage Component
 * - Full-screen background image of a train
 * - Right-biased floating glassmorphism login form
 */
const LoginPage = () => {
  return (
    <div 
      className="min-h-screen w-full flex items-center justify-end font-sans overflow-hidden bg-cover bg-center bg-no-repeat relative"
      style={{ backgroundImage: `url(${loginBg})` }}
    >
      {/* Gradient overlay to ensure contrast and readability */}
      <div className="absolute inset-0 bg-gradient-to-r from-black/40 via-transparent to-[#0F172A]/90 z-0"></div>

      {/* Floating Login Card */}
      <div className="w-full lg:w-[480px] bg-[#F0F9FF]/95 backdrop-blur-xl rounded-2xl shadow-2xl z-10 relative mx-4 lg:mx-0 lg:mr-24 xl:mr-32 p-8 border border-white/50 max-h-[95vh] overflow-y-auto">
        <div className="my-auto py-2 flex flex-col items-center justify-center">
          <LoginForm />
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
