import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import InvestmentSimulator from './InvestmentSimulator';
import api from '../api/client';

// The simulator's data and UI are under test; the external API and
// unrelated navigation are isolated (CRA's Jest does not resolve Router v7).
jest.mock('../api/client');
jest.mock('react-router-dom', () => ({
    Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>
}), { virtual: true });

const marketEndpoint = '/api/investments/market';
const portfolioEndpoint = '/api/investments/portfolio';
const stock = { symbol: 'AAPL', name: 'Apple Inc.', price: 175.5, dayChange: 0.5 };
const holding = { _id: 'holding-1', symbol: 'MSFT', quantity: 1, averageBuyPrice: 100, totalReturn: 5, returnPercentage: 5 };
const ok = (data) => ({ data: { success: true, data } });
const portfolioResponse = (entries = []) => ok({
    portfolio: entries,
    totalPortfolioValue: entries.length ? 105 : 0,
    availableToInvest: 150
});

const marketPanel = () => screen.getByRole('region', { name: 'Market' });
const holdingsPanel = () => screen.getByRole('region', { name: 'Your Virtual Portfolio' });
const countRequests = (endpoint) => api.get.mock.calls.filter(([path]) => path === endpoint).length;

describe('Stock market and virtual portfolio data states', () => {
    beforeEach(() => {
        api.get.mockReset();
        api.post.mockReset();
    });

    it('shows visible independent loading states and clears them after successful fetches', async () => {
        let resolveMarket;
        let resolvePortfolio;
        api.get.mockImplementation((endpoint) => new Promise(resolve => {
            if (endpoint === marketEndpoint) resolveMarket = resolve;
            else resolvePortfolio = resolve;
        }));
        const { unmount } = render(<InvestmentSimulator />);

        expect(within(marketPanel()).getByRole('status')).toHaveTextContent('Loading stocks');
        expect(within(holdingsPanel()).getByRole('status')).toHaveTextContent('Loading portfolio');
        expect(marketPanel()).toHaveAttribute('aria-busy', 'true');
        expect(holdingsPanel()).toHaveAttribute('aria-busy', 'true');
        expect(screen.getByRole('link', { name: /Back to Dashboard/i })).toBeInTheDocument();
        expect(within(marketPanel()).getByRole('textbox')).toBeDisabled();

        await act(async () => resolveMarket(ok([stock])));
        expect(within(marketPanel()).getByText('AAPL')).toBeInTheDocument();
        expect(marketPanel()).toHaveAttribute('aria-busy', 'false');
        expect(within(holdingsPanel()).getByRole('status')).toHaveTextContent('Loading portfolio');

        await act(async () => resolvePortfolio(portfolioResponse([holding])));
        expect(await within(holdingsPanel()).findByText('MSFT')).toBeInTheDocument();
        expect(holdingsPanel()).toHaveAttribute('aria-busy', 'false');
        expect(api.get).toHaveBeenCalledWith(marketEndpoint, expect.objectContaining({
            timeout: 15000, signal: expect.anything()
        }));
        const signal = api.get.mock.calls[0][1].signal;
        unmount();
        expect(signal.aborted).toBe(true);
    });

    it('distinguishes empty data from a failure and refreshes an empty stock list', async () => {
        let calls = 0;
        api.get.mockImplementation(async endpoint => endpoint === marketEndpoint
            ? ok(calls++ === 0 ? [] : [stock])
            : portfolioResponse());
        render(<InvestmentSimulator />);

        expect(await within(marketPanel()).findByText('No stocks are available right now.')).toBeInTheDocument();
        expect(await within(holdingsPanel()).findByText(/No investments yet/)).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();

        fireEvent.click(within(marketPanel()).getByRole('button', { name: 'Refresh stocks' }));
        expect(await within(marketPanel()).findByText('AAPL')).toBeInTheDocument();
        expect(countRequests(marketEndpoint)).toBe(2);
        expect(countRequests(portfolioEndpoint)).toBe(1);
    });

    it('keeps successful holdings visible when the stock request fails and retries only stocks', async () => {
        let calls = 0;
        api.get.mockImplementation(async endpoint => {
            if (endpoint === portfolioEndpoint) return portfolioResponse([holding]);
            if (calls++ === 0) throw new Error('Network failed');
            return ok([stock]);
        });
        render(<InvestmentSimulator />);

        expect(await within(marketPanel()).findByRole('alert')).toHaveTextContent('Unable to load stocks');
        expect(await within(holdingsPanel()).findByText('MSFT')).toBeInTheDocument();
        fireEvent.click(within(marketPanel()).getByRole('button', { name: 'Retry stocks' }));
        expect(await within(marketPanel()).findByText('AAPL')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(countRequests(marketEndpoint)).toBe(2);
        expect(countRequests(portfolioEndpoint)).toBe(1);
    });

    it('keeps successful stocks visible when portfolio times out and retries only the portfolio', async () => {
        let calls = 0;
        api.get.mockImplementation(async endpoint => {
            if (endpoint === marketEndpoint) return ok([stock]);
            if (calls++ === 0) throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
            return portfolioResponse([holding]);
        });
        render(<InvestmentSimulator />);

        expect(await within(holdingsPanel()).findByRole('alert')).toHaveTextContent('Unable to load portfolio');
        expect(await within(marketPanel()).findByText('AAPL')).toBeInTheDocument();
        fireEvent.click(within(holdingsPanel()).getByRole('button', { name: 'Retry portfolio' }));
        expect(await within(holdingsPanel()).findByText('MSFT')).toBeInTheDocument();
        expect(countRequests(marketEndpoint)).toBe(1);
        expect(countRequests(portfolioEndpoint)).toBe(2);
    });

    it.each([
        [{ data: { success: false } }, { data: { success: false } }],
        [ok({}), ok({ portfolio: null })],
        [ok([{ ...stock, price: null }]), ok({ portfolio: [], totalPortfolioValue: null, availableToInvest: 150 })],
    ])('shows errors instead of blank screens on unsuccessful or malformed responses', async (market, portfolio) => {
        api.get.mockImplementation(async endpoint => endpoint === marketEndpoint ? market : portfolio);
        render(<InvestmentSimulator />);
        expect(await within(marketPanel()).findByRole('alert')).toHaveTextContent('Unable to load stocks');
        expect(await within(holdingsPanel()).findByRole('alert')).toHaveTextContent('Unable to load portfolio');
        expect(within(marketPanel()).queryByText(/No stocks/)).not.toBeInTheDocument();
        expect(within(holdingsPanel()).queryByText(/No investments/)).not.toBeInTheDocument();
    });

    it('distinguishes no search matches from an empty API response', async () => {
        api.get.mockImplementation(async endpoint => endpoint === marketEndpoint ? ok([stock]) : portfolioResponse());
        render(<InvestmentSimulator />);
        expect(await within(marketPanel()).findByText('AAPL')).toBeInTheDocument();

        fireEvent.change(within(marketPanel()).getByRole('textbox'), { target: { value: 'not-a-match' } });
        expect(within(marketPanel()).getByRole('status')).toHaveTextContent('No stocks match your search.');
        expect(within(marketPanel()).queryByText('No stocks are available right now.')).not.toBeInTheDocument();
        fireEvent.change(within(marketPanel()).getByRole('textbox'), { target: { value: 'apple' } });
        expect(within(marketPanel()).getByText('AAPL')).toBeInTheDocument();
        expect(countRequests(marketEndpoint)).toBe(1);
    });
});
