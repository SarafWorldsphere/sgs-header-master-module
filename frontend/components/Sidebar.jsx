
"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";

import {
  Home,
  Users,
  GraduationCap,
  FileText,
  TrendingUp,
  Bell,
  BellRing,
  ClipboardCheck,
  CalendarDays,
  LogOut,
  Activity,
  ListChecks,
} from "lucide-react";

import LogoutModal from "@/components/LogoutModal";
import { useSchool, schoolLogo } from "@saraswati/tenant-kit";

export default function Sidebar({ isOpen, onClose }) {
  const router = useRouter();
  const pathname = usePathname();

  const [showLogout, setShowLogout] = useState(false);
  const school = useSchool();

  const menuItems = [
    { id: "dashboard", href: "/dashboard", label: "Dashboard", icon: Home },
    { id: "students", href: "/students", label: "Students", icon: Users },
    { id: "teachers", href: "/teachers", label: "Teachers", icon: GraduationCap },
    { id: "otherUsers", href: "/other-users", label: "Other Users", icon: Users },
    // { id: "reports", href: "/reports", label: "Reports", icon: FileText },
    { id: "performance", href: "/performance", label: "Performance", icon: Activity },
    { id: "coverage", href: "/coverage", label: "Syllabus Coverage", icon: TrendingUp },
    { id: "completion", href: "/completion", label: "Subject Completion", icon: ListChecks },
    { id: "teacherAlerts", href: "/teacher-alerts", label: "Teacher Alerts", icon: BellRing },
    { id: "markingCorrections", href: "/marking-corrections", label: "Marking Corrections", icon: ClipboardCheck },
    { id: "notifications", href: "/notifications", label: "Notifications", icon: Bell },
    // { id: "functions", href: "/functions", label: "Functions", icon: CalendarDays },
    { id: "platformActivity", href: "/platform-activity", label: "Platform Activity", icon: Activity },

    { id: "logout", label: "Logout", icon: LogOut, danger: true },
  ];

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("role");
    sessionStorage.clear();

    document.cookie =
      "sgs_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 UTC";

    window.location.href = process.env.NEXT_PUBLIC_LOGOUT_URL;
  };

  const handleClick = (item) => {
    if (item.id === "logout") {
      setShowLogout(true);
      return;
    }

    if (item.href) {
      router.push(item.href);
    }

    if (window.innerWidth <= 900) {
      onClose();
    }
  };

  return (
    <>
      <div className={`sidebar ${isOpen ? "open" : ""}`}>
        <div>
          <div className="brand-box">
            <div className="flex flex-row items-center px-5 py-6">
              <img
                src={schoolLogo(school.tenantId)}
                alt={`${school.shortName || school.schoolName} Logo`}
                className="w-16 h-16 rounded-full object-contain school-logo"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />

              <h2 className="mt-4 text-xl font-bold text-center">
                {`${school.shortName} School`}
              </h2>

              <p className="mt-1 text-sm text-gray-300">
                Headmaster Dashboard
              </p>
            </div>
          </div>

          <div className="menu-list">
            {menuItems.map((item) => {
              const Icon = item.icon;

              const active = item.href
                ? pathname === item.href ||
                  pathname?.startsWith(`${item.href}/`)
                : false;

              return (
                <button
                  key={item.id}
                  className={`menu-btn ${
                    active ? "active" : ""
                  } ${item.danger ? "logout-style" : ""}`}
                  onClick={() => handleClick(item)}
                >
                  <Icon size={18} />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {isOpen && (
        <div
          className="sidebar-overlay"
          onClick={onClose}
        />
      )}

      <LogoutModal
        open={showLogout}
        onCancel={() => setShowLogout(false)}
        onConfirm={handleLogout}
      />
    </>
  );
}
