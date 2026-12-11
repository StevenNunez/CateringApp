import { Amplify } from 'aws-amplify';
// Lo genera Amplify en cada build (npx ampx pipeline-deploy / generate outputs).
import outputs from '../amplify_outputs.json';

Amplify.configure(outputs);
