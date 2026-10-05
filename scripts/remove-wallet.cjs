const fs = require('fs');

let content = fs.readFileSync('src/components/dashboard/student-panel.tsx', 'utf8');

// Remove WalletTopUpModal import
content = content.replace(/import\s*\{?\s*WalletTopUpModal\s*\}?\s*from\s*['\"]@\/components\/payment\/wallet-topup-modal['\"];?/g, '');

// Remove showTopUpModal state
content = content.replace(/const\s+\[showTopUpModal,\s*setShowTopUpModal\]\s*=\s*useState\(false\);/g, '');

// Remove "topup_wallet" action type string
content = content.replace(/\|\s*"topup_wallet"/g, '');

// Remove the actual <WalletTopUpModal ... /> component usage
content = content.replace(/<WalletTopUpModal[\s\S]*?\/>/g, '');

// Remove "wallet" from txnFilter
content = content.replace(/\|\s*"wallet"/g, '');

// Replace the Wallet Button in quick actions with just Pay Fees or nothing
content = content.replace(/onClick=\{\(\)\s*=>\s*setShowTopUpModal\(true\)\}/g, 'onClick={() => setActiveTab("fees")}');
content = content.replace(/<PlusCircle size=\{16\} \/> Add Money \(Top Up\)/g, '<CreditCard size={16} /> Pay Fees');
content = content.replace(/<PlusCircle size=\{16\} \/> Add Money/g, '<CreditCard size={16} /> Pay Fees');

// Change Total Available Balance text to Total Outstanding Dues
content = content.replace(/TOTAL AVAILABLE BALANCE/g, 'TOTAL OUTSTANDING DUES');
content = content.replace(/\{formatTaka\(store\.balances\.availableBalance,\s*false\)\}/g, '{formatTaka(store.balances.totalDue, false)}');
content = content.replace(/Neo Digital Wallet/g, 'Total Paid This Month');
content = content.replace(/\{formatTaka\(store\.balances\.walletBalance,\s*false\)\}/g, '{formatTaka(store.balances.paidThisMonth, false)}');
content = content.replace(/Linked Banking Funds/g, 'Pending Approvals');
content = content.replace(/\{formatTaka\(store\.balances\.availableBalance\s*-\s*store\.balances\.walletBalance,\s*false\)\}/g, '{formatTaka(store.balances.pendingAmount, false)}');
content = content.replace(/INSTITUTIONAL WALLET SPECIFICATION/g, 'STUDENT FINANCIAL PROFILE');
content = content.replace(/Wallet Account ID/g, 'Financial ID');

// Remove wallet from chatbot responses
content = content.replace(/Your active Neo Wallet balance is.*?(?:`|'|")/g, 'You currently have ${formatTaka(store.balances.totalDue, false)} in outstanding dues.`');
content = content.replace(/and\s*\r?\n?\s*\$\{formatTaka\(store\.balances\.walletBalance,\s*false\)\}\s*in your wallet/g, '');

fs.writeFileSync('src/components/dashboard/student-panel.tsx', content);

console.log("Done updating student-panel.tsx");
