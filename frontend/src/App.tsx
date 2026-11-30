import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ResQProvider } from './context/ResQContext';
import { AlgorithmComparisonPage } from './pages/AlgorithmComparisonPage';
import { BenchmarkAnalyticsPage } from './pages/BenchmarkAnalyticsPage';
import { CityNetworkPage } from './pages/CityNetworkPage';
import { CountryRoutePage } from './pages/CountryRoutePage';
import { FleetDispatchPage } from './pages/FleetDispatchPage';
import { OverviewPage } from './pages/OverviewPage';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <ResQProvider>
        <Layout>
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/network" element={<CityNetworkPage />} />
            <Route path="/country" element={<CountryRoutePage />} />
            <Route path="/compare" element={<AlgorithmComparisonPage />} />
            <Route path="/benchmarks" element={<BenchmarkAnalyticsPage />} />
            <Route path="/dispatch" element={<FleetDispatchPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
      </ResQProvider>
    </BrowserRouter>
  );
};

export default App;
