
import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import Navbar from './components/Navbar';
import DemoBanner from './components/DemoBanner';
import Footer from './components/Footer';
import WhatsAppButton from './components/WhatsAppButton';
import Home from './pages/Home';
import Products from './pages/Products';
import BuildMenu from './pages/BuildMenu';
import LoginForm from './components/LoginForm';
import RegisterForm from './components/RegisterForm';
import Orders from './pages/Orders';
import ErrorBoundary from './components/ErrorBoundary';
import PrivateRoute from './components/PrivateRoute';
import Contact from './pages/Contact';

// El panel admin (con react-calendar) solo lo usan los administradores:
// se carga bajo demanda para no inflar el bundle de los clientes.
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));

const PageLoader = () => (
  <div className="flex items-center justify-center min-h-[50vh] text-muted animate-pulse">Cargando...</div>
);
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';

function App() {
  return (
    <AuthProvider>
      <Router>
        <div className="min-h-screen bg-background text-foreground flex flex-col">
          <DemoBanner />
          <Navbar />
          <main className="flex-grow">
            <ErrorBoundary>
              <Routes>
                <Route path="/login" element={<LoginForm />} />
                <Route path="/signup" element={<RegisterForm />} />
                <Route path="/contact" element={<Contact />} />
                {/* El menú es público: se puede mirar sin cuenta; el carrito pide login. */}
                <Route path="/" element={<Home />} />
                <Route path="/products" element={<Products />} />
                <Route path="/arma-tu-menu" element={<BuildMenu />} />
                <Route element={<PrivateRoute />}>
                  <Route path="/orders" element={<Orders />} />
                </Route>
                <Route element={<PrivateRoute adminOnly />}>
                  <Route
                    path="/admin"
                    element={
                      <Suspense fallback={<PageLoader />}>
                        <AdminDashboard />
                      </Suspense>
                    }
                  />
                </Route>
                <Route path="/register" element={<Navigate to="/signup" replace />} />
                <Route path="/cart" element={<Navigate to="/products" replace />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </ErrorBoundary>
          </main>
          <Footer />
          <WhatsAppButton />
          <ToastContainer
            position="bottom-right"
            autoClose={3000}
            limit={3}
            hideProgressBar={false}
            newestOnTop
            closeOnClick
            rtl={false}
            pauseOnFocusLoss
            draggable
            pauseOnHover
            theme="colored"
            toastClassName="rounded-lg font-sans"
            bodyClassName="text-sm"
          />
        </div>
      </Router>
    </AuthProvider>
  );
}

export default App;