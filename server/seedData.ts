export interface SeedDocumentInput {
  id: string;
  title: string;
  filename: string;
  category: string;
  fileType: 'pdf' | 'txt' | 'md';
  content: string;
}

export const SEED_DOCUMENTS: SeedDocumentInput[] = [
  {
    id: 'seed-intern-assignment',
    title: 'Intern Project Assignment Brief',
    filename: 'Intern_Project_Assignment_Secure_Credentials.pdf',
    category: 'Project Brief',
    fileType: 'pdf',
    content: `# Intern Project Assignment: Website Development, RAG Implementation, and Sarvam AI Integration

## Purpose of the Assignment
Build a small but complete web application that uses a Retrieval-Augmented Generation (RAG) system to answer questions from a set of documents. Connect the application to Sarvam AI using the credentials provided separately through an approved secure channel, deploy it online, and verify that the same main features work on both a local machine and in production.

## Core Website Requirements
1. Have a clear layout usable on both desktop and mobile viewports.
2. Allow a user to ask questions through a simple, intuitive interface.
3. Provide a way to add or select the documents used by the application.
4. Show the answer clearly and identify the source document where possible.
5. Display useful error messages when something goes wrong or when no answer is available.

## Required 7-Step RAG Workflow
1. Read the uploaded or selected documents and extract their text.
2. Split the extracted text into smaller sections (chunks).
3. Create embeddings for those chunks using a suitable embedding model.
4. Save the embeddings and document details in a vector database or suitable persistent vector store.
5. When a user asks a question, retrieve the most relevant chunks from the selected documents.
6. Send the user question and retrieved content to the language generation model.
7. Return a grounded answer based strictly on the retrieved content, with source details where possible.
The system must never invent an answer when the documents do not contain enough information; it must clearly state that it could not find enough information in the available sources.

## Sarvam AI Credentials & Safe Key Handling
The Sarvam AI API key and configuration are shared separately through an approved secure channel.
- Do not upload the real .env file to GitHub or any public repository.
- Add .env to .gitignore and provide an .env.example file with placeholder values only.
- Keep the API key strictly on the server side; do not expose it in frontend code or error messages.
- Configure the same required environment variables in the hosting provider's private environment-variable settings.
- Never copy API keys into documents, emails, source code, screenshots, or public repositories.

## Minimum Test Cases
- A question answered by a document: Retrieves relevant content and returns a useful, cited answer.
- A question not covered by the documents: Clearly says it cannot find enough information.
- An invalid or unsupported file: Displays a clear error message and does not crash.
- Missing or invalid API configuration: Handles the error gracefully without revealing credentials.
- A fresh deployment or server restart: The application still works and required data remains available.

## Evaluation Rubric (Total: 100 marks)
- Website and user experience: 15 marks
- RAG workflow and answer quality: 30 marks
- Sarvam AI integration and safe key handling: 15 marks
- Deployment and local/production consistency: 20 marks
- Code organisation and maintainability: 10 marks
- Testing and documentation: 10 marks

## Submission Checklist
- Source-code repository link
- Live website link
- README with setup and run instructions
- List of environment variable names (without secret values)
- Short explanation or diagram of the application architecture
- Screenshots or a short demo video showing the application working
- Evidence that the main workflow works locally and after deployment`
  },
  {
    id: 'seed-nimbus-manual',
    title: 'Nimbus Router X2 Manual',
    filename: 'nimbus_router_x2_manual.md',
    category: 'Product Manual',
    fileType: 'md',
    content: `# Nimbus Router X2 — Quick Setup & Troubleshooting Guide

## Hardware Specifications
The Nimbus Router X2 is a tri-band Wi-Fi 6E mesh router supporting up to 5.4 Gbps combined wireless throughput. It includes one 2.5 Gbps WAN port, three 1 Gbps LAN ports, and a USB 3.2 port for local storage sharing. Recommended coverage is up to 2,800 sq ft per node, supporting up to 120 concurrent client devices. Power input is 12V / 2.5A DC via the bundled adapter.

## Front LED Status Indicators
- Solid white: Booting or firmware initialization in progress (typically 60–90 seconds).
- Solid blue: Connected to the internet and operating normally.
- Blinking amber: Searching for upstream ISP connection or awaiting WAN DHCP lease.
- Solid red: Hardware fault or Ethernet link failure on the WAN port.
- Blinking purple: Mesh pairing mode is active for 180 seconds.

## Factory Reset Procedure
To perform a full factory reset on the Nimbus Router X2, keep the device powered on, insert a paperclip into the recessed Reset pinhole next to the USB port, and hold for exactly 12 seconds until the LED flashes amber three times. Release the button and wait 2 minutes for the router to reboot with default credentials printed on the underside label. Note that resetting clears custom VLAN tags, port forwarding rules, and guest Wi-Fi passwords.

## Warranty & RMA Support
Every Nimbus Router X2 carries a 24-month limited hardware warranty from the original invoice date covering manufacturing defects and power adapter failures. Liquid damage, lightning surges, and unauthorized third-party firmware installations void the warranty. For RMA requests, submit the 12-character serial number starting with "NX2-" along with proof of purchase to hardware-support@nimbus-net.example within 30 days of diagnosing the fault.`
  },
  {
    id: 'seed-hr-policy',
    title: 'Employee Leave & Remote Work Policy',
    filename: 'employee_leave_remote_policy.txt',
    category: 'Company Policy',
    fileType: 'txt',
    content: `Meridian Labs — Leave and Remote Work Policy (Effective FY 2026)

1. Annual Paid Time Off (PTO)
Full-time employees accrue 20 days of paid annual leave per calendar year, credited monthly at 1.67 days per month. Up to 5 unused PTO days may carry over into Q1 of the following year; any balance above 5 days expires on March 31 unless a written extension is approved by HR. Interns and contractors do not accrue annual PTO but receive paid public holidays falling on scheduled workdays.

2. Sick and Wellness Leave
Employees are entitled to 10 paid sick days per year without requiring a doctor's certificate for absences of 1 to 2 consecutive workdays. Absences of 3 or more consecutive days require a medical note uploaded to the HR portal within 48 hours of returning to work.

3. Hybrid & Remote Work Schedule
Core collaboration hours are 10:00 AM to 4:00 PM in the employee's team base timezone. Engineering and product teams follow a hybrid schedule with Tuesday and Thursday designated as in-office collaboration days. Remote work from an international location is permitted for up to 15 business days per year with manager approval submitted at least 2 weeks in advance.

4. Home Office Equipment Stipend
New full-time hires receive a one-time $650 ergonomic desk and peripheral stipend during their first 90 days. Eligible items include monitors, keyboards, mice, laptop stands, webcams, and office chairs. Receipts must be submitted in the expense portal within 30 days of purchase; reimbursement is processed on the next payroll cycle.`
  },
  {
    id: 'seed-support-sla',
    title: 'Customer Support SLA & Billing Guide',
    filename: 'customer_support_sla_billing.md',
    category: 'Support Guide',
    fileType: 'md',
    content: `# Customer Support SLA & Billing Reference

## Response Time SLAs by Plan
- Starter Plan ($49/month): Email support only, Monday–Friday 09:00–18:00 IST. Initial response target is 24 business hours for all inquiries.
- Growth Plan ($199/month): Email and chat support. Severity 1 (service outage) receives an initial response within 2 hours; Severity 2 (degraded feature) within 8 business hours; Severity 3 (general questions) within 24 hours.
- Enterprise Plan (Custom): 24/7 dedicated incident channel and named solutions engineer. Severity 1 initial response target is 30 minutes with a 99.95% monthly uptime commitment.

## Billing Cycles & Invoice Payment
All subscriptions renew automatically on the first calendar day of the billing month or annual anniversary. Growth and Enterprise accounts may pay via ACH bank transfer or net-30 corporate invoice upon request. Failed card payments trigger three automatic retry attempts over 7 days before an account enters read-only grace mode.

## Refunds & Plan Cancellation
Monthly plans can be cancelled at any time before the renewal date; access continues until the end of the current paid period with no partial-month refunds. Annual plans are eligible for a full refund only if cancelled within 14 calendar days of initial purchase or renewal. To request a refund, billing administrators must submit the invoice ID through the Billing console.`
  }
];
