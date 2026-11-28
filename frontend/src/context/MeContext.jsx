import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useAuth } from "@clerk/react";
import { useApi, errMsg } from "@/lib/api";

const MeContext = createContext(null);

export function MeProvider({ children }) {
  const { isSignedIn, isLoaded } = useAuth();
  const api = useApi();
  const [me, setMe] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await api.get("/me");
      setMe(res.data);
      setError(null);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (!isLoaded) return;
    if (isSignedIn) {
      refresh();
    } else {
      setMe(null);
      setLoading(false);
    }
  }, [isLoaded, isSignedIn, refresh]);

  useEffect(() => {
    if (!isSignedIn) return undefined;
    const t = setInterval(refresh, 30000);
    return () => clearInterval(t);
  }, [isSignedIn, refresh]);

  return <MeContext.Provider value={{ me, error, loading: loading || !isLoaded, refresh }}>{children}</MeContext.Provider>;
}

export const useMe = () => useContext(MeContext);
export const ROLE_BASE = { student: "/student", company: "/company", college: "/college", super_admin: "/admin" };
