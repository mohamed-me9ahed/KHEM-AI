import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from './components/ui/Toast';
import { ThemeProvider } from './context/ThemeContext';
import { DataModeProvider } from './context/DataModeContext';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute, PublicOnlyRoute } from './components/auth/ProtectedRoute';
import { DashboardLayout } from './components/layout/DashboardLayout';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { OrdersPage } from './pages/OrdersPage';
import { KitchenPage } from './pages/KitchenPage';
import { BotConversationsPage } from './pages/BotConversationsPage';
import { OwnerBridgePage } from './pages/OwnerBridgePage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { EarningsPage } from './pages/EarningsPage';
import { MenuPage } from './pages/MenuPage';
import { InventoryPage } from './pages/InventoryPage';
import { RecipesPage } from './pages/RecipesPage';
import { CustomersPage } from './pages/CustomersPage';
import { NotFoundPage } from './pages/PlaceholderPages';

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <DataModeProvider>
          <AuthProvider>
            <BrowserRouter>
              <Routes>
                <Route
                  path="/login"
                  element={
                    <PublicOnlyRoute>
                      <LoginPage />
                    </PublicOnlyRoute>
                  }
                />
                <Route
                  element={
                    <ProtectedRoute>
                      <DashboardLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<OverviewPage />} />
                  <Route path="orders" element={<OrdersPage />} />
                  <Route path="kitchen" element={<KitchenPage />} />
                  <Route path="bot-conversations" element={<BotConversationsPage />} />
                  <Route path="owner-chat" element={<OwnerBridgePage />} />
                  <Route path="analytics" element={<AnalyticsPage />} />
                  <Route path="earnings" element={<EarningsPage />} />
                  <Route path="menu" element={<MenuPage />} />
                  <Route path="inventory" element={<InventoryPage />} />
                  <Route path="recipes" element={<RecipesPage />} />
                  <Route path="customers" element={<CustomersPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Routes>
            </BrowserRouter>
          </AuthProvider>
        </DataModeProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
