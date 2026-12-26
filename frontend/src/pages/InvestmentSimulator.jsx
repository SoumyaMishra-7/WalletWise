import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client';
import { FaGraduationCap, FaChartLine, FaArrowLeft, FaDollarSign, FaSearch, FaInfoCircle } from 'react-icons/fa';
import './InvestmentSimulator.css';
import { toast } from 'react-hot-toast';

const FETCH_TIMEOUT_MS = 15000;
const MARKET_ENDPOINT = '/api/investments/market';
const PORTFOLIO_ENDPOINT = '/api/investments/portfolio';

const isStock = (stock) => stock && typeof stock.symbol === 'string' &&
    typeof stock.name === 'string' && Number.isFinite(stock.price) &&
    Number.isFinite(stock.dayChange);

const isHolding = (holding) => holding && typeof holding.symbol === 'string' &&
    Number.isFinite(holding.quantity) && Number.isFinite(holding.averageBuyPrice) &&
    Number.isFinite(holding.totalReturn) && Number.isFinite(holding.returnPercentage);

const isMarket = (data) => Array.isArray(data) && data.every(isStock);
const isPortfolio = (data) => data && Array.isArray(data.portfolio) &&
    data.portfolio.every(isHolding) && Number.isFinite(data.totalPortfolioValue) &&
    Number.isFinite(data.availableToInvest);

// Load the stock market and portfolio independently. One failure should not
// hide the other panel, and an empty successful response is not an error.
const useInvestmentResource = (endpoint, validate) => {
    const [resource, setResource] = useState({ status: 'loading', data: null });
    const pendingRequest = useRef(null);

    const refresh = useCallback(async () => {
        pendingRequest.current?.abort();
        const controller = new AbortController();
        pendingRequest.current = controller;
        setResource({ status: 'loading', data: null });
        try {
            const response = await api.get(endpoint, {
                timeout: FETCH_TIMEOUT_MS,
                signal: controller.signal
            });
            if (!response.data?.success || !validate(response.data.data)) {
                throw new Error('Invalid investment response');
            }
            if (!controller.signal.aborted) {
                setResource({ status: 'ready', data: response.data.data });
            }
        } catch (error) {
            if (!controller.signal.aborted) {
                setResource({ status: 'error', data: null });
            }
        }
    }, [endpoint, validate]);

    useEffect(() => {
        refresh();
        return () => pendingRequest.current?.abort();
    }, [refresh]);

    return { ...resource, refresh };
};

const PanelStatus = ({ status, loadingMessage, errorMessage, retryLabel, onRetry, children }) => {
    if (status === 'loading') {
        return <p className="investment-status" role="status">{loadingMessage}</p>;
    }
    if (status === 'error') {
        return (
            <div className="investment-status investment-status-error">
                <p role="alert">{errorMessage}</p>
                <button className="investment-retry" type="button" onClick={onRetry}>
                    {retryLabel}
                </button>
            </div>
        );
    }
    return children;
};

const InvestmentSimulator = () => {
    const market = useInvestmentResource(MARKET_ENDPOINT, isMarket);
    const holdings = useInvestmentResource(PORTFOLIO_ENDPOINT, isPortfolio);
    const marketData = market.data ?? [];
    const portfolio = holdings.data?.portfolio ?? [];
    const [searchTerm, setSearchTerm] = useState('');
    const [activeTooltip, setActiveTooltip] = useState(null);

    const handleBuy = async (symbol) => {
        try {
            const response = await api.post('/api/investments/buy', { symbol, quantity: 1 });
            if (response.data?.success) {
                toast.success(`Bought 1 share of ${symbol}`);
                holdings.refresh();
                market.refresh();
            }
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to buy share');
        }
    };

    const handleSell = async (symbol) => {
        try {
            const response = await api.post('/api/investments/sell', { symbol, quantity: 1 });
            if (response.data?.success) {
                toast.success(`Sold 1 share of ${symbol}`);
                holdings.refresh();
                market.refresh();
            }
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to sell share');
        }
    };

    const educationalTerms = {
        'ETF': 'Exchange Traded Fund. A basket of securities that trades like a stock.',
        'Market Cap': 'Total market value of a company\'s outstanding shares.',
        'Dividend': 'A distribution of a portion of a company\'s earnings to its shareholders.',
        'Bull Market': 'A financial market where prices are rising or expected to rise.',
        'Bear Market': 'A financial market where prices are falling or expected to fall.'
    };

    const filteredMarket = marketData.filter(stock =>
        stock.symbol.toLowerCase().includes(searchTerm.toLowerCase()) ||
        stock.name.toLowerCase().includes(searchTerm.toLowerCase())
    );

    return (
        <div className="simulator-page">
            <header className="simulator-topbar">
                <Link to="/dashboard" className="back-link">
                    <FaArrowLeft /> Back to Dashboard
                </Link>

                <span className="eyebrow">Virtual Trading</span>
                <h1>Micro-Investment Simulator 📈</h1>
                <p>Learn to invest your budget surplus safely. Zero financial risk.</p>
            </header>

            <div className="simulator-grid">
                <div className="left-column">
                    {/* Portfolio Summary */}
                    <section className="portfolio-summary card" aria-labelledby="portfolio-heading" aria-busy={holdings.status === 'loading'}>
                        <h2 id="portfolio-heading"><FaDollarSign aria-hidden="true" /> Your Virtual Portfolio</h2>
                        <PanelStatus
                            status={holdings.status}
                            loadingMessage="Loading portfolio holdings…"
                            errorMessage="Unable to load portfolio holdings. Please try again."
                            retryLabel="Retry portfolio"
                            onRetry={holdings.refresh}
                        >
                            {holdings.status === 'ready' && (
                                <>
                                    <div className="balances">
                                        <div className="balance-item">
                                            <span className="label">Invested Value</span>
                                            <span className="value">${holdings.data.totalPortfolioValue.toFixed(2)}</span>
                                        </div>
                                        <div className="balance-item">
                                            <span className="label">Virtual Cash (From Savings)</span>
                                            <span className="value">${holdings.data.availableToInvest.toFixed(2)}</span>
                                        </div>
                                    </div>

                                    <div className="holdings">
                                        <h3>Current Holdings</h3>
                                        {portfolio.length === 0 ? (
                                            <p className="investment-status" role="status">No investments yet. Start by buying shares in the market.</p>
                                        ) : (
                                            <div className="holdings-table-scroll" role="region" aria-label="Portfolio holdings table" tabIndex={0}>
                                                <table className="holdings-table">
                                                    <thead>
                                                        <tr>
                                                            <th scope="col">Symbol</th>
                                                            <th scope="col">Qty</th>
                                                            <th scope="col">Avg Price</th>
                                                            <th scope="col">Total Return</th>
                                                            <th scope="col">Action</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {portfolio.map(inv => (
                                                            <tr key={inv._id || inv.symbol}>
                                                                <td>{inv.symbol}</td>
                                                                <td>{inv.quantity}</td>
                                                                <td>${inv.averageBuyPrice.toFixed(2)}</td>
                                                                <td className={inv.totalReturn >= 0 ? 'positive' : 'negative'}>
                                                                    ${inv.totalReturn.toFixed(2)} ({inv.returnPercentage.toFixed(2)}%)
                                                                </td>
                                                                <td>
                                                                    <button onClick={() => handleSell(inv.symbol)} className="btn-sm btn-sell">Sell 1</button>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                        </PanelStatus>
                    </section>

                    {/* Educational Area */}
                    <section className="education-area card">
                        <h2><FaGraduationCap /> Learning Hub</h2>
                        <p>Hover over terms to learn their definitions:</p>
                        
                        <div className="terms-grid">
                            {Object.entries(educationalTerms).map(([term, def]) => (
                                <div
                                    key={term}
                                    className="term-chip"
                                    onMouseEnter={() => setActiveTooltip(term)}
                                    onMouseLeave={() => setActiveTooltip(null)}
                                >
                                    {term} <FaInfoCircle />
                                    {activeTooltip === term && (
                                        <div className="tooltip">{def}</div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                </div>

                <div className="right-column">
                    {/* Market Search */}
                    <section className="market-area card" aria-labelledby="market-heading" aria-busy={market.status === 'loading'}>
                        <h2 id="market-heading"><FaChartLine aria-hidden="true" /> Market</h2>
                        <div className="search-bar">
                            <FaSearch aria-hidden="true" />
                            <input
                                type="text"
                                placeholder="Search stocks..."
                                aria-label="Search stocks"
                                value={searchTerm}
                                disabled={market.status !== 'ready' || marketData.length === 0}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                        </div>

                        <PanelStatus
                            status={market.status}
                            loadingMessage="Loading stocks…"
                            errorMessage="Unable to load stocks. Please try again."
                            retryLabel="Retry stocks"
                            onRetry={market.refresh}
                        >
                            <div className="stock-list">
                                {marketData.length === 0 ? (
                                    <div className="investment-status">
                                        <p role="status">No stocks are available right now.</p>
                                        <button className="investment-retry" type="button" onClick={market.refresh}>Refresh stocks</button>
                                    </div>
                                ) : filteredMarket.length === 0 ? (
                                    <p className="investment-status" role="status">No stocks match your search.</p>
                                ) : (
                                    filteredMarket.map(stock => (
                                        <div key={stock.symbol} className="stock-card">
                                            <div className="stock-info">
                                                <h3>{stock.symbol}</h3>
                                                <span>{stock.name}</span>
                                            </div>
                                            <div className="stock-price">
                                                <strong className="price">${stock.price.toFixed(2)}</strong>
                                                <span className={`change ${stock.dayChange >= 0 ? 'positive' : 'negative'}`}>
                                                    {stock.dayChange >= 0 ? '+' : ''}{stock.dayChange}%
                                                </span>
                                            </div>
                                            <button onClick={() => handleBuy(stock.symbol)} className="btn-buy">Buy</button>
                                        </div>
                                    ))
                                )}
                            </div>
                        </PanelStatus>
                    </section>
                </div>
            </div>
        </div>
    );
};

export default InvestmentSimulator;
