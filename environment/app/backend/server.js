const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// In-memory data store. Kept intentionally simple since the app only
// needs to survive a single server process lifetime for this exercise.
let flights = [];
let nextFlightId = 1;
let nextPassengerId = 1;

const FREE_ALLOWANCE_KG = 20;

function findFlight(id) {
  return flights.find((f) => f.id === id) || null;
}

function isFlightNumTakenByAnotherFlight(flightNum, excludeId) {
  const lower = flightNum.toLowerCase();
  return flights.some((f) => f.id !== excludeId && f.flightNum.toLowerCase() === lower);
}

function enrichFlight(flight) {
  let currentCargoKg = 0;
  let totalRawWeight = 0;
  flight.passengers.forEach((p) => {
    currentCargoKg += p.bagWeightKg;
    if (!p.canceled) {
      totalRawWeight += p.bagWeightKg;
    }
  });
  const overageKg = Math.max(0, totalRawWeight - FREE_ALLOWANCE_KG);
  const totalOverageFees = Math.round(flight.feePerOverKg * overageKg * 100) / 100;
  return {
    ...flight,
    currentCargoKg,
    totalOverageFees,
    passengers: flight.passengers.filter((p) => !p.canceled)
  };
}

app.get('/api/flights', (req, res) => {
  res.json(flights.map(enrichFlight));
});

app.post('/api/flights', (req, res) => {
  const flightNum = typeof req.body.flightNum === 'string' ? req.body.flightNum.trim() : '';
  const maxCargoKg = Number(req.body.maxCargoKg);
  const feePerOverKg = Number(req.body.feePerOverKg);
  if (!flightNum || !Number.isFinite(maxCargoKg) || maxCargoKg <= 0 || !Number.isFinite(feePerOverKg) || feePerOverKg < 0) {
    return res.status(400).json({ error: 'a flight number, a positive cargo capacity, and a non-negative fee are required' });
  }
  const newFlight = { id: nextFlightId++, flightNum, maxCargoKg, feePerOverKg, passengers: [] };
  flights.push(newFlight);
  res.status(201).json(enrichFlight(newFlight));
});

app.put('/api/flights/:id/rename', (req, res) => {
  const id = Number(req.params.id);
  const flight = findFlight(id);
  if (!flight) {
    return res.status(404).json({ error: `no flight with id ${id}` });
  }
  const newFlightNum = typeof req.body.flightNum === 'string' ? req.body.flightNum.trim() : '';
  if (!newFlightNum) {
    return res.status(400).json({ error: 'a flight number is required' });
  }
  flight.flightNum = newFlightNum;
  res.status(200).json(enrichFlight(flight));
});

app.delete('/api/flights/:id', (req, res) => {
  const id = req.params.id;
  const index = flights.findIndex((f) => f.id === id);
  if (index === -1) {
    return res.status(404).json({ error: `no flight with id ${id}` });
  }
  flights.splice(index, 1);
  res.status(200).json({ deleted: true, id });
});

app.post('/api/flights/:id/passengers', (req, res) => {
  const id = Number(req.params.id);
  const flight = findFlight(id);
  if (!flight) {
    return res.status(404).json({ error: `no flight with id ${id}` });
  }
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const bagWeightKg = Number(req.body.bagWeightKg);
  if (!name || !Number.isFinite(bagWeightKg) || bagWeightKg <= 0) {
    return res.status(400).json({ error: 'a passenger name and a positive bag weight are required' });
  }

  const currentLoad = flight.passengers
    .filter((p) => !p.canceled)
    .reduce((sum, p) => sum + p.bagWeightKg, 0);

  if (currentLoad + bagWeightKg >= flight.maxCargoKg) {
    return res.status(400).json({ error: 'exceeds flight cargo capacity' });
  }

  const newPassenger = { id: nextPassengerId++, name, bagWeightKg, canceled: false };
  flight.passengers.push(newPassenger);
  res.status(201).json(enrichFlight(flight));
});

app.delete('/api/flights/:fId/passengers/:pId', (req, res) => {
  const fId = Number(req.params.fId);
  const pId = Number(req.params.pId);
  const flight = findFlight(fId);
  if (!flight) {
    return res.status(404).json({ error: `no flight with id ${fId}` });
  }
  const passenger = flight.passengers.find((p) => p.id === pId);
  if (!passenger) {
    return res.status(404).json({ error: `no passenger with id ${pId}` });
  }
  passenger.canceled = true;
  res.status(200).json({ canceled: true, id: pId });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`AeroBag backend listening on port ${PORT}`);
});

module.exports = app;
