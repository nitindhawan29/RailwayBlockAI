import React from "react";
import { Search, Bell, PanelLeftOpen, PanelLeftClose } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";

export const Header = ({ departmentName = "DASHBOARD", isSidebarOpen = true, onToggleSidebar }) => {
  return (
    <header className="flex justify-between items-center h-16 px-6 sticky top-0 z-40 bg-white/70 backdrop-blur-xl border-b border-white/40 shadow-[0_4px_20px_rgba(0,0,0,0.02)] relative">
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleSidebar}
          className="text-on-surface-variant hover:text-secondary h-9 w-9"
          aria-label="Toggle sidebar"
        >
          {isSidebarOpen ? (
            <PanelLeftClose className="h-5 w-5" />
          ) : (
            <PanelLeftOpen className="h-5 w-5" />
          )}
        </Button>
        <h2 className="text-[24px] font-extrabold text-[#1E3A8A] tracking-tight uppercase">
          {departmentName}
        </h2>
      </div>

      <div className="flex items-center gap-5">
        <div className="relative hidden sm:block">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-outline z-10" />
          <Input
            type="text"
            placeholder="Search operational data..."
            className="pl-10 pr-4 h-9 rounded-full -low text-[14px] w-64 border-outline-variant"
          />
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="text-on-surface-variant hover:text-secondary relative h-9 w-9"
          aria-label="Notifications"
        >
          <Bell className="h-5 w-5" />
          <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-error rounded-full ring-2 ring-surface"></span>
        </Button>

        <Avatar className="h-9 w-9 border border-outline-variant cursor-pointer hover:opacity-90 transition-opacity">
          <AvatarImage src="https://ui-avatars.com/api/?name=Admin&background=1E3A8A&color=fff" alt="Admin" />
          <AvatarFallback>AD</AvatarFallback>
        </Avatar>
      </div>
    </header>
  );
};

export default Header;
