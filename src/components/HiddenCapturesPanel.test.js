import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import HiddenCapturesPanel from './HiddenCapturesPanel';
import GameCapturesService from '../services/GameCapturesService';

jest.mock('../services/GameCapturesService', () => ({
  __esModule: true,
  default: {
    getHiddenCaptures: jest.fn(),
    unhide: jest.fn(),
    unhideAll: jest.fn(),
  },
}));

const capture = {
  name: 'Project Zomboid 2026-11-08 12-36-21.jpg',
  filePath: 'C:\\GamePilot\\session-captures\\Project Zomboid\\shot.jpg',
  capturedAt: new Date(2026, 10, 8, 12, 36, 21).getTime(),
  kind: 'image',
  source: 'gamepilot-auto',
  titleHint: 'Project Zomboid',
};

beforeEach(() => {
  jest.clearAllMocks();
});

test('renders nothing when there are no hidden captures', async () => {
  GameCapturesService.getHiddenCaptures.mockResolvedValue([]);
  const { container } = render(<HiddenCapturesPanel />);
  await waitFor(() => expect(GameCapturesService.getHiddenCaptures).toHaveBeenCalled());
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});

test('lists hidden captures and unhides one', async () => {
  GameCapturesService.getHiddenCaptures.mockResolvedValueOnce([capture]).mockResolvedValueOnce([]);
  GameCapturesService.unhide.mockReturnValue(true);

  render(<HiddenCapturesPanel />);

  expect(await screen.findByText('Hidden captures (1)')).toBeInTheDocument();
  expect(screen.getByText(/auto frame/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Unhide' }));

  expect(GameCapturesService.unhide).toHaveBeenCalledWith(capture);
  await waitFor(() => expect(screen.queryByText('Hidden captures (1)')).not.toBeInTheDocument());
});

test('can unhide all hidden captures', async () => {
  GameCapturesService.getHiddenCaptures.mockResolvedValue([capture]);
  GameCapturesService.unhideAll.mockReturnValue(true);

  render(<HiddenCapturesPanel />);

  fireEvent.click(await screen.findByRole('button', { name: 'Unhide all' }));

  expect(GameCapturesService.unhideAll).toHaveBeenCalled();
});
