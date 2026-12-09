import { Accordion, AccordionDetails, AccordionSummary, Container, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';

const questions = [
  [
    'How are group funds protected?',
    "After all withdrawal requests are approved by the group's appointed Admins, a 2-hour staging period allows members to raise suspicion flags to stop withdrawals. If a flag is not removed at the staging deadline, the funds are sent back to the group's contributions.",
  ],
  [
    'What happens when a withdrawal is rejected or disputed?',
    'If any Group Admin rejects a withdrawal request, the Group Creator must submit a new request. Members can also flag suspicious withdrawals, even after Admin approval.',
  ],
  [
    'What does it cost to use Akiba?',
    'Akiba offers Personal and Group subscription plans with different group limits and features. Any applicable transaction charges are disclosed before a transaction is confirmed.',
  ],
];

export default function FAQ() {
  return (
    <Container id="faq" sx={{ py: { xs: 9, md: 14 }, scrollMarginTop: 100 }}>
      <Typography variant="h4" sx={{ mb: 5 }}>Frequently asked questions</Typography>
      {questions.map(([question, answer]) => (
        <Accordion key={question} disableGutters sx={{ py: 1 }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography component="span" variant="subtitle2">{question}</Typography>
          </AccordionSummary>
          <AccordionDetails>
            <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 850 }}>
              {answer}
            </Typography>
          </AccordionDetails>
        </Accordion>
      ))}
    </Container>
  );
}
