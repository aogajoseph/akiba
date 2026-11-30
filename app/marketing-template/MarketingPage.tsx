'use client';
import CssBaseline from '@mui/material/CssBaseline';
import Divider from '@mui/material/Divider';
import GlobalStyles from '@mui/material/GlobalStyles';
import AppTheme from './shared-theme/AppTheme';
import AppAppBar from './components/AppAppBar';
import Hero from './components/Hero';
import LogoCollection from './components/LogoCollection';
import Features from './components/Features';
import HowItWorks from './components/HowItWorks';
import GettingStarted from './components/GettingStarted';
import RolesAndProtocols from './components/RolesAndProtocols';
import Pricing from './components/Pricing';
import FAQ from './components/FAQ';
import Footer from './components/Footer';
export default function MarketingPage(props:{disableCustomTheme?:boolean}){return <AppTheme {...props}><CssBaseline enableColorScheme/><GlobalStyles styles={{'html[data-mui-color-scheme="light"] body':{backgroundColor:'var(--template-palette-background-default)',color:'var(--template-palette-text-primary)'},'html[data-mui-color-scheme="dark"] body':{backgroundColor:'var(--template-palette-background-default)',color:'var(--template-palette-text-primary)'}}}/><AppAppBar/><Hero/><LogoCollection/><Features/><Divider/><HowItWorks/><GettingStarted/><RolesAndProtocols/><Divider/><Pricing/><Divider/><FAQ/><Divider/><Footer/></AppTheme>}
