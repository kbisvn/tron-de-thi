import React, { useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';

interface Me {
  email: string;
  name: string;
}

export const UserMenu: React.FC = () => {
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    fetch('/api/me')
      .then((r) => (r.ok ? r.json() : null))
      .then(setMe)
      .catch(() => setMe(null));
  }, []);

  if (!me) return null;

  const logout = async () => {
    await fetch('/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  };

  return (
    <button
      type="button"
      onClick={logout}
      className="text-xs text-stone-300 hover:text-white hover:bg-stone-800 px-2.5 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
      title={`Đang đăng nhập: ${me.email}. Bấm để đăng xuất.`}
      aria-label={`Đăng xuất ${me.email}`}
    >
      <span className="hidden xl:inline max-w-40 truncate">{me.name}</span>
      <LogOut className="w-3.5 h-3.5" />
    </button>
  );
};

export default UserMenu;
