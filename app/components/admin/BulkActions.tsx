import React from 'react';
import styles from '../admin_page.module.css';

const options = {
  'add_balance': 'הוסף מטבעות',
  'reduce_balance': 'הפחת מטבעות',
  'reset_password': 'איפוס סיסמה'
};

const balanceActions = ['add_balance', 'reduce_balance'];

interface BulkActionsProps {
  selectedUsers: string[];
  adminEmail?: string | null;
  onSuccess: () => void;
  onError: (message: string) => void;
}

const BulkActions: React.FC<BulkActionsProps> = ({ selectedUsers, adminEmail, onSuccess, onError }) => {
  const [actionType, setActionType] = React.useState('');
  const [balanceAmount, setBalanceAmount] = React.useState('');

  const getAdminHeaders = (baseHeaders: Record<string, string> = {}) => {
    if (!adminEmail) return baseHeaders;
    return {
      ...baseHeaders,
      'x-user-email': adminEmail,
    };
  };

  const handleAction = async () => {
    try {
      if (!actionType) {
        onError('Please select an action');
        return;
      }
      if (balanceActions.includes(actionType) && !balanceAmount) {
        onError('Please enter an amount');
        return;
      }

      if (actionType === "reset_password") {
        const response = await fetch(`/api/users`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ emails: selectedUsers, action: 'send_setup_link' })
        });
        if (!response.ok) throw new Error((await response.json()).error || 'Failed to send setup links');
      } else {
        let amount = parseInt(balanceAmount, 10);
        if (!Number.isFinite(amount) || amount <= 0) {
          onError('Please enter a positive amount');
          return;
        }
        if (actionType === 'reduce_balance') amount = -amount;
        const response = await fetch(`/api/users/coins`, {
          method: 'POST',
          headers: getAdminHeaders({
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({ users: selectedUsers, amount })
        });

        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.error || 'Failed to perform bulk action');
        }
      }

      setActionType('');
      setBalanceAmount('');
      onSuccess();
    } catch (err) {
      console.error('Error performing bulk action:', err);
      onError('Failed to perform action');
    }
  };

  return (
    <div className={styles.bulkActions}>
      <select
        value={actionType}
        onChange={(e) => setActionType(e.target.value)}
        className={styles.actionSelect}
      >
        <option value="">בחר אפשרות</option>
        {Object.entries(options).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      
      {balanceActions.includes(actionType) && (
        <input
          type="number"
          value={balanceAmount}
          onChange={(e) => setBalanceAmount(e.target.value)}
          placeholder="Amount"
          className={styles.balanceInput}
        />
      )}

      <button
        onClick={handleAction}
        className={styles.actionButton}
        disabled={!actionType}
      >
        אישור
      </button>
    </div>
  );
};

export default BulkActions;
