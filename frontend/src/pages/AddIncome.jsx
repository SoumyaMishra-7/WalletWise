import React, { useState, useEffect } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useAuth } from '../context/AuthContext';
import { getCurrencySymbol } from '../utils/currency';
import { useVault } from '../context/VaultContext';
import { encryptNote } from '../services/encryption';
import VaultSetup from '../components/Vault/VaultSetup';
import VaultUnlock from '../components/Vault/VaultUnlock';
import { Lock, Unlock } from 'lucide-react';
import './AddExpense.css'; // Reusing the clean CSS

const AddIncome = ({ isOpen, onClose, onSuccess }) => {
  const { isCorporate } = useWorkspace();
  const defaultCategory = isCorporate ? 'salary' : 'pocket_money';
  const [formData, setFormData] = useState({
    amount: '',
    category: defaultCategory,
    date: new Date().toISOString().split('T')[0],
    description: '',
    sourceNature: 'earned' // New behavioral component
  });
  const [loading, setLoading] = useState(false);

  // Vault States
  const { isVaultEnabled, isUnlocked, cryptoKey } = useVault();
  const [isEncrypted, setIsEncrypted] = useState(false);
  const [showVaultSetup, setShowVaultSetup] = useState(false);
  const [showVaultUnlock, setShowVaultUnlock] = useState(false);

  const { user } = useAuth();
  const currencySymbol = getCurrencySymbol(user?.currency);

  useEffect(() => {
    if (isOpen) setFormData(prev => ({ ...prev, category: defaultCategory }));
  }, [isOpen, defaultCategory]);

  const incomeCategories = [
    { value: 'pocket_money', label: 'Pocket Money' },
    { value: 'salary', label: isCorporate ? 'Salary / Bonus' : 'Internship / Salary' },
    { value: 'freelance', label: 'Freelancing' },
    { value: 'gift', label: 'Gift / Windfall' },
    { value: 'investment', label: 'Investments' },
    { value: 'other', label: 'Other' }
  ];

  if (isCorporate) {
    const order = ['salary', 'freelance', 'investment', 'gift', 'other', 'pocket_money'];
    incomeCategories.sort((a, b) => order.indexOf(a.value) - order.indexOf(b.value));
  }

  // Behavioral Trace: How the user perceives this money
  const sourceNatureOptions = [
    { value: 'earned', label: 'Hard-Earned' },
    { value: 'planned', label: 'Planned / Regular' },
    { value: 'windfall', label: 'Unexpected / Gift' },
    { value: 'passive', label: 'Passive / Returns' }
  ];

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!formData.amount || isNaN(formData.amount) || Number(formData.amount) <= 0) {
      alert('Please enter a valid amount');
      return;
    }

    const transactionData = {
      type: 'income',
      amount: Number(formData.amount),
      category: formData.category,
      date: formData.date,
      sourceNature: formData.sourceNature // Behavioral context
    };

    setLoading(true);

    if (isEncrypted) {
      if (!isUnlocked || !cryptoKey) {
        setLoading(false);
        setShowVaultUnlock(true);
        return;
      }
      try {
        const cipherBlob = await encryptNote(formData.description || '', cryptoKey);
        transactionData.isEncrypted = true;
        transactionData.encryptedData = cipherBlob;
        transactionData.description = ''; // never send plaintext
        finalizeSubmit(transactionData);
      } catch (err) {
        setLoading(false);
        alert("Encryption failed.");
      }
    } else {
      transactionData.isEncrypted = false;
      transactionData.description = formData.description || '';
      finalizeSubmit(transactionData);
    }
  };

  const finalizeSubmit = async (transactionData) => {
    try {
      if (onSuccess) {
        await onSuccess(transactionData);
      }
      onClose();

      setFormData({
        amount: '',
        category: defaultCategory,
        date: new Date().toISOString().split('T')[0],
        description: '',
        sourceNature: 'earned'
      });
      setIsEncrypted(false);
    } catch (err) {
      // Interceptor handles the toast
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  if (!isOpen) return null;

  return (
    <div className="expense-modal-overlay">
      <div className="expense-modal-content">
        <div className="expense-modal-header" style={{ background: 'linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%)' }}>
          <h2 style={{ color: '#166534' }}>{isCorporate ? 'Record Income' : 'Add Allowance / Income'}</h2>
          <button className="close-expense-btn" onClick={onClose} disabled={loading} style={{ color: '#166534', borderColor: '#bbf7d0' }}>
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {/* Amount Field */}
          <div className="expense-form-group">
            <label htmlFor="amount">Income Amount</label>
            <div className="expense-amount-input">
              <span className="currency-label" style={{ color: '#16a34a' }}>{currencySymbol}</span>
              <input
                type="number"
                id="amount"
                name="amount"
                value={formData.amount}
                onChange={handleChange}
                placeholder="0.00"
                style={{ borderColor: '#86efac', color: '#16a34a' }}
                required
                autoFocus
                disabled={loading}
              />
            </div>
          </div>

          {/* Behavioral Component: Source Nature */}
          <div className="expense-form-group">
            <label>Nature of this Income (Behavioral Trace)</label>
            <div className="selection-grid">
              {sourceNatureOptions.map(option => (
                <button
                  key={option.value}
                  type="button"
                  className={`selection-btn ${formData.sourceNature === option.value ? 'active' : ''}`}
                  style={formData.sourceNature === option.value ? { background: '#dcfce7', borderColor: '#22c55e', color: '#166534' } : {}}
                  onClick={() => setFormData(prev => ({ ...prev, sourceNature: option.value }))}
                  disabled={loading}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {/* Category Selection */}
          <div className="expense-form-group">
            <label>Income Category</label>
            <div className="selection-grid">
              {incomeCategories.map(cat => (
                <button
                  key={cat.value}
                  type="button"
                  className={`selection-btn ${formData.category === cat.value ? 'active' : ''}`}
                  style={formData.category === cat.value ? { background: '#dcfce7', borderColor: '#22c55e', color: '#166534' } : {}}
                  onClick={() => setFormData(prev => ({ ...prev, category: cat.value }))}
                  disabled={loading}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="form-row-flex">
            <div className="expense-form-group flex-1">
              <label htmlFor="date">Date Received</label>
              <input
                type="date"
                id="date"
                name="date"
                value={formData.date}
                onChange={handleChange}
                disabled={loading}
              />
            </div>
          </div>

          {/* Description */}
          <div className="expense-form-group">
            <div className="vault-toggle-header">
              <label htmlFor="description">Notes (Optional)</label>

              {isVaultEnabled ? (
                <button
                  type="button"
                  onClick={() => setIsEncrypted(!isEncrypted)}
                  className={`vault-toggle-btn ${isEncrypted ? 'encrypted-active' : ''}`}
                >
                  {isEncrypted ? <Lock size={14} /> : <Unlock size={14} />}
                  {isEncrypted ? 'Encrypted' : 'Encrypt Note'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowVaultSetup(true)}
                  className="vault-setup-prompt-btn"
                >
                  <Lock size={14} /> Enable Privacy Vault
                </button>
              )}
            </div>

            <textarea
              id="description"
              name="description"
              value={formData.description}
              onChange={handleChange}
              placeholder={isEncrypted ? "This note will be encrypted on your device." : "Source details or upcoming plans for this money..."}
              className={isEncrypted ? "encrypted-textarea-bg" : ""}
              rows="2"
              disabled={loading}
            />
          </div>

          {/* Form Actions */}
          <div className="expense-form-actions">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            
            <button
              type="submit"
              className="btn-primary"
              disabled={loading}
              style={{ background: '#16a34a' }}
            >
              {loading ? "Processing..." : "Save Income"}
            </button>
          </div>
        </form>
      </div>

      {showVaultSetup && (
        <VaultSetup
          onClose={() => setShowVaultSetup(false)}
          onSuccess={() => setIsEncrypted(true)}
        />
      )}

      {showVaultUnlock && (
        <VaultUnlock
          onClose={() => setShowVaultUnlock(false)}
        />
      )}
    </div>
  );
};

export default AddIncome;
