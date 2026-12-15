import { within } from '@testing-library/react';

export const actIdIn = (cell: HTMLElement) => cell.textContent.slice(within(cell).getByRole('link').textContent.length);
