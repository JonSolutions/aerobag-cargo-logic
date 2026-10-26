import React, { useCallback, useEffect, useState } from 'react';
import * as api from './api';
import './App.css';

function FlightCard({ flight, passengerForm, onFormChange, onDeleteFlight, onRenameFlight, onAddPassenger, onCancelPassenger }) {
  const [renameValue, setRenameValue] = useState(flight.flightNum);

  async function handleAddSubmit(e) {
    e.preventDefault();
    await onAddPassenger(flight.id);
  }

  async function handleRenameSubmit(e) {
    e.preventDefault();
    await onRenameFlight(flight.id, renameValue);
  }

  return (
    <div className="flight-card" data-testid={`flight-${flight.id}`}>
      <div className="flight-header">
        <h2 style={{ margin: 0 }} data-testid={`flightnum-${flight.id}`}>
          {flight.flightNum}
        </h2>
        <button className="btn-small btn-danger" onClick={() => onDeleteFlight(flight.id)} data-testid={`del-flight-${flight.id}`}>
          Delete
        </button>
      </div>

      <form onSubmit={handleRenameSubmit} style={{ marginBottom: '15px' }}>
        <input
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          style={{ width: '150px' }}
          data-testid={`rename-input-${flight.id}`}
        />
        <button type="submit" className="btn-small" data-testid={`rename-btn-${flight.id}`}>
          Rename
        </button>
      </form>

      <div style={{ fontSize: '14px', color: '#4a5568', marginBottom: '15px' }}>
        <span data-testid={`cargo-${flight.id}`} style={{ marginRight: '15px', fontWeight: 'bold' }}>
          Cargo: {flight.currentCargoKg} / {flight.maxCargoKg} kg
        </span>
        <span data-testid={`revenue-${flight.id}`}>Overage Fees: ${flight.totalOverageFees.toFixed(2)}</span>
      </div>

      <form
        onSubmit={handleAddSubmit}
        style={{ marginBottom: '15px', display: 'flex', flexDirection: 'column', gap: '8px' }}
      >
        <input
          value={passengerForm.name || ''}
          onChange={(e) => onFormChange(flight.id, 'name', e.target.value)}
          placeholder="Passenger Name"
          required
        />
        <input
          value={passengerForm.weight || ''}
          onChange={(e) => onFormChange(flight.id, 'weight', e.target.value)}
          type="number"
          placeholder="Bag (kg)"
          required
        />
        <button type="submit" data-testid={`add-btn-${flight.id}`}>
          Add Passenger
        </button>
      </form>

      <div style={{ minHeight: '60px' }}>
        <h4 style={{ margin: '0 0 10px 0' }}>Manifest:</h4>
        {flight.passengers.length === 0 && <p style={{ color: '#a0aec0', fontSize: '13px', margin: 0 }}>No bags checked yet.</p>}
        {flight.passengers.length > 0 && (
          <div className="manifest-list" data-testid={`manifest-${flight.id}`}>
            {flight.passengers.map((p) => (
              <div key={p.id} className="passenger-row" data-testid={`pass-${p.id}`}>
                <span>
                  {p.name} ({p.bagWeightKg}kg)
                </span>
                <button
                  className="btn-small btn-danger"
                  onClick={() => onCancelPassenger(flight.id, p.id)}
                  data-testid={`cancel-${p.id}`}
                >
                  Cancel
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [flights, setFlights] = useState([]);
  const [form, setForm] = useState({ flightNum: '', maxCargoKg: '', feePerOverKg: '' });
  const [passengerForms, setPassengerForms] = useState({});
  const [error, setError] = useState('');

  const fetchFlights = useCallback(async () => {
    setFlights(await api.getFlights());
  }, []);

  useEffect(() => {
    fetchFlights().catch((e) => setError(e.message));
  }, [fetchFlights]);

  async function handleCreateFlight(e) {
    e.preventDefault();
    setError('');
    try {
      await api.createFlight(form.flightNum, form.maxCargoKg, form.feePerOverKg);
      setForm({ flightNum: '', maxCargoKg: '', feePerOverKg: '' });
      await fetchFlights();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRenameFlight(id, flightNum) {
    setError('');
    try {
      await api.renameFlight(id, flightNum);
      await fetchFlights();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteFlight(id) {
    setError('');
    try {
      await api.deleteFlight(id);
      await fetchFlights();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAddPassenger(flightId) {
    setError('');
    try {
      const form = passengerForms[flightId] || {};
      await api.addPassenger(flightId, form.name, form.weight);
      setPassengerForms((prev) => ({ ...prev, [flightId]: { name: '', weight: '' } }));
      await fetchFlights();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCancelPassenger(flightId, passengerId) {
    setError('');
    try {
      await api.cancelPassenger(flightId, passengerId);
    } catch (err) {
      setError(err.message);
    }
  }

  function updateForm(id, field, value) {
    setPassengerForms((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [field]: value } }));
  }

  return (
    <div className="container">
      <div className="header">
        <h1 style={{ margin: 0 }}>AeroBag Cargo Manager</h1>
      </div>

      {error && (
        <div className="banner banner--error" data-testid="error-banner">
          {error}
        </div>
      )}

      <form onSubmit={handleCreateFlight} className="flight-card" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '25px' }}>
        <input
          value={form.flightNum}
          onChange={(e) => setForm({ ...form, flightNum: e.target.value })}
          placeholder="Flight #"
          required
          style={{ width: '120px' }}
        />
        <input
          value={form.maxCargoKg}
          onChange={(e) => setForm({ ...form, maxCargoKg: e.target.value })}
          type="number"
          placeholder="Max Cargo (kg)"
          required
          style={{ width: '110px' }}
        />
        <input
          value={form.feePerOverKg}
          onChange={(e) => setForm({ ...form, feePerOverKg: e.target.value })}
          type="number"
          step="0.01"
          placeholder="Fee/kg"
          required
          style={{ width: '90px' }}
        />
        <button type="submit" data-testid="create-flight-btn">
          Add Flight
        </button>
      </form>

      <div className="flight-grid" data-testid="flight-grid">
        {flights.map((flight) => (
          <FlightCard
            key={flight.id}
            flight={flight}
            passengerForm={passengerForms[flight.id] || {}}
            onFormChange={updateForm}
            onDeleteFlight={handleDeleteFlight}
            onRenameFlight={handleRenameFlight}
            onAddPassenger={handleAddPassenger}
            onCancelPassenger={handleCancelPassenger}
          />
        ))}
      </div>
    </div>
  );
}
