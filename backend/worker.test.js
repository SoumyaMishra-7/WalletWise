jest.mock('./utils/mailer', () => ({
    sendEmail: jest.fn().mockResolvedValue({}),
}));

const { escapeHtml, processBillReminders } = require('./worker');
const { sendEmail } = require('./utils/mailer');
const User = require('./models/User');
const Subscription = require('./models/Subscription');
const mockdate = require('mockdate');

describe('Production email template HTML escaping', () => {
    afterEach(() => {
        mockdate.reset();
        jest.clearAllMocks();
    });

    it.each([
        ['<b>Text</b>', '&lt;b&gt;Text&lt;/b&gt;'],
        ['AT&T', 'AT&amp;T'],
        ['name="test"', 'name=&quot;test&quot;'],
        ["it's", 'it&#x27;s'],
        [null, ''],
        [undefined, ''],
        [0, '0'],
        ['Monthly subscription ₹10', 'Monthly subscription ₹10'],
        ['<img data-label="onerror">', '&lt;img data-label=&quot;onerror&quot;&gt;'],
    ])('escapes %p using the actual production helper', (value, expected) => {
        expect(escapeHtml(value)).toBe(expected);
    });

    it('encodes user-controlled fields in the real reminder email', async () => {
        mockdate.set(new Date(2024, 0, 1, 10));
        const user = await User.create({
            studentId: 'ESCAPE001',
            email: 'reminder@example.test',
            fullName: '<b>Student & Friend</b>',
            notificationPrefs: { billRemindersEnabled: true, reminderDaysBefore: 3 },
        });
        await Subscription.create({
            userId: user._id,
            name: '<em>Plan "Daily"</em>',
            category: "<i>Student's budget</i>",
            currency: '₹',
            amount: 25,
            nextDueDate: new Date(2024, 0, 4, 12),
            isActive: true,
        });

        await processBillReminders();

        expect(sendEmail).toHaveBeenCalledTimes(1);
        const email = sendEmail.mock.calls[0][0];
        expect(email.to).toBe('reminder@example.test');
        expect(email.html).toContain('&lt;b&gt;Student &amp; Friend&lt;/b&gt;');
        expect(email.html).toContain('&lt;em&gt;Plan &quot;Daily&quot;&lt;/em&gt;');
        expect(email.html).toContain('&lt;i&gt;Student&#x27;s budget&lt;/i&gt;');
        expect(email.html).toContain('₹25');
        expect(email.html).not.toContain('<b>Student');
        expect(email.html).not.toContain('<em>Plan');
        expect(email.html).not.toContain('<i>Student');
    });
});
