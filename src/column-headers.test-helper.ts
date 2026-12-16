import { screen } from '@testing-library/react';

/** A column's label as shown, without the instructions Carbon reads out on a sortable header. */
const label = (header: HTMLElement) =>
  header.querySelector('.cds--table-header-label')?.textContent ?? header.textContent;

export const columnHeaders = () => screen.getAllByRole('columnheader').map(label);

/** Each column a screen reader is told is sorted, by its label, with the direction it is told. */
export const sortedColumns = () =>
  screen
    .getAllByRole('columnheader')
    .filter((header) => (header.getAttribute('aria-sort') ?? 'none') !== 'none')
    .map((header) => [label(header), header.getAttribute('aria-sort')]);
