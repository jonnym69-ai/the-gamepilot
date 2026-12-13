import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import FarewellsSection from './FarewellsSection';
import FarewellService from '../services/FarewellService';

beforeEach(() => {
  localStorage.clear();
});

test('renders nothing when there are no farewells', () => {
  const { container } = render(<FarewellsSection />);
  expect(container).toBeEmptyDOMElement();
});

test('lists farewells with date, platform and playtime receipt', () => {
  FarewellService.add(
    {
      name: 'Hades II',
      platform: 'Steam',
      appid: '1145360',
      time_played: 1830,
    },
    { uninstalledAt: '2026-12-01T12:00:00.000Z' }
  );

  render(<FarewellsSection />);

  expect(screen.getByText('Farewells')).toBeInTheDocument();
  expect(screen.getByText('Hades II')).toBeInTheDocument();
  expect(screen.getByText(/Steam · uninstalled/)).toBeInTheDocument();
  expect(screen.getByText(/30h 30m played/)).toBeInTheDocument();
});

test('adds and edits a farewell note inline', () => {
  FarewellService.add({ name: 'Celeste', platform: 'Steam', appid: '504230', time_played: 120 });

  render(<FarewellsSection />);

  fireEvent.click(screen.getByRole('button', { name: /add a note/i }));
  fireEvent.click(screen.getByRole('button', { name: 'making space' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  expect(screen.getByRole('button', { name: /making space/ })).toBeInTheDocument();
  expect(FarewellService.list()[0].note).toBe('making space');
});
