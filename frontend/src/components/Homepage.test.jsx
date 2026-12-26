import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import Homepage from './Homepage';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });
jest.mock('./Navbar', () => ({ __esModule: true, default: () => null }));
jest.mock('framer-motion', () => {
  const React = require('react');
  const component = tag => React.forwardRef(({ variants, initial, animate, whileInView, whileHover, viewport, transition, ...props }, ref) =>
    React.createElement(tag, { ...props, ref }));
  return { motion: new Proxy({}, { get: (_, tag) => component(tag) }) };
});

describe('Homepage feature Learn more links', () => {
  beforeEach(() => {
    HTMLElement.prototype.scrollIntoView = jest.fn();
    window.matchMedia = jest.fn().mockReturnValue({ matches: false });
  });

  it.each([
    ['Flexible Budgeting', 'how-budgeting', 'Set up your dashboard and budget'],
    ['Visual Reports', 'how-reports', 'Review your visual reports weekly'],
  ])('links %s to its own public feature information and moves focus', (feature, target, title) => {
    render(<Homepage />);
    const link = screen.getByRole('link', { name: 'Learn more about ' + feature });
    expect(link).toHaveAttribute('href', '#' + target);
    const destination = document.getElementById(target);
    expect(destination).toHaveTextContent(title);
    expect(destination).toHaveAttribute('tabindex', '-1');
    link.focus();
    expect(link).toHaveFocus();
    // Native anchor activation (mouse or Enter) dispatches a click.
    fireEvent.click(link);
    expect(destination).toHaveFocus();
    expect(destination.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('does not animate the target scroll when reduced motion is requested', () => {
    window.matchMedia.mockReturnValue({ matches: true });
    render(<Homepage />);
    fireEvent.click(screen.getByRole('link', { name: 'Learn more about Flexible Budgeting' }));
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: 'instant', block: 'start' });
  });
});
