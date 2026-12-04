import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { setUnauthorizedHandler, tokenStore } from "./lib/api";
import { LoginPage } from "./pages/LoginPage";
import { PostsPage } from "./pages/PostsPage";
import { EditorPage } from "./pages/EditorPage";
import { Layout } from "./components/Layout";

export function App() {
  const [token, setToken] = useState<string | null>(() => tokenStore.get());
  const [expired, setExpired] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    setUnauthorizedHandler(() => {
      tokenStore.clear();
      setToken(null);
      setExpired(true);
      navigate("/login");
    });
  }, [navigate]);

  const logout = () => {
    tokenStore.clear();
    setToken(null);
    setExpired(false);
    navigate("/login");
  };

  if (!token) {
    return (
      <Routes>
        <Route
          path="/login"
          element={
            <LoginPage
              expired={expired}
              onLogin={(t) => {
                tokenStore.set(t);
                setToken(t);
                setExpired(false);
                navigate("/posts");
              }}
            />
          }
        />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <Layout onLogout={logout}>
      <Routes>
        <Route path="/posts" element={<PostsPage />} />
        <Route path="/posts/new" element={<EditorPage />} />
        <Route path="/posts/:id" element={<EditorPage />} />
        <Route path="*" element={<Navigate to="/posts" replace />} />
      </Routes>
    </Layout>
  );
}
