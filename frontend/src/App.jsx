import { Routes, Route, Navigate } from 'react-router-dom';
import Abyss from './pages/Abyss';
import Auth from './components/Auth';
import { useAuth } from './context/useAuth';

export default function App() {
  const { token } = useAuth();
  return (
    <Routes>
      <Route path="/" element={token ? <Abyss key={token} /> : <Auth key="login" />} />
      <Route path="/forgot-password" element={<Auth key="forgot" mode="forgot-password" />} />
      <Route path="/reset-password" element={<Auth key="reset" mode="reset-password" />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
