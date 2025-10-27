import axios from 'axios';
import prisma from '$lib/prisma'

import { redirect } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';

import { v4 as uuidv4 } from 'uuid';


/**
 * @param {Object} params - OAuth parameters
 * @param {string} params.access_token - Access token
 */
async function fetchUserData(params) {
  const url = 'https://www.googleapis.com/oauth2/v1/userinfo'

  // console.log('access token', params)
  try {
    const response = await axios.get(url, {
      params,
      headers: {},
      timeout: 60000 // timeout in milliseconds
    })
    return response.data
  } catch (error) {
    console.error('Error:', error)
  }
}

/** @type {import('@sveltejs/kit').ServerLoad} */
export async function load({ url, cookies }) {
  const code = url.searchParams.get('code')
  const redirect_uri = env.GOOGLE_LOGIN_DOMAIN + '/login'

    // Check if the user is already authenticated
  if (code != null) {
    const tokenParams = {
      grant_type: 'authorization_code',
      code,
      redirect_uri,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET
    }
    let info

    try {
      const response = await axios.post('https://accounts.google.com/o/oauth2/token', tokenParams)
      info = response.data
    } catch (error) {
      console.error('Error:', error)
    }

    const user_info = await fetchUserData({ access_token: info.access_token })

    const session_id = uuidv4()
    
    await prisma.user.upsert({
      where: { email: user_info.email },
      update: { 
        session_id: session_id,
        profilePhoto: user_info.picture,
        lastLogin: new Date() 
      },
      create: {
        email: user_info.email,
        name: user_info.name,
        profilePhoto: user_info.picture,
        user_id: user_info.id,
        session_id: session_id
      }
    })

    await cookies.set('session', session_id, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: true,
      maxAge: 60 * 60 * 24 * 7 // one week
    });
        
    throw redirect(307, '/bounce');
  }

  // Check for existing session
  const sessionId = cookies.get('session');
  if (sessionId) {
    const user = await prisma.user.findUnique({
      where: { session_id: sessionId }
    });
    
    if (user) {
      throw redirect(307, '/bounce');
    }
  }

  return {
    google_url: google_login_url,
    isDevLoginEnabled: env.ALLOW_DEV_LOGIN === 'true'
  }
}

export const actions = {
	default: async ({ request, cookies }) => {
		if (env.ALLOW_DEV_LOGIN !== 'true') {
			return;
		}

		const data = await request.formData();
		const email = data.get('email');

		if (!email) {
			return;
		}

		const session_id = uuidv4();

		await prisma.user.upsert({
			where: { email: email },
			update: {
				session_id: session_id,
				lastLogin: new Date()
			},
			create: {
				email: email,
				name: 'Dev User',
				user_id: uuidv4(),
				session_id: session_id
			}
		});

		await cookies.set('session', session_id, {
			path: '/',
			httpOnly: true,
			sameSite: 'strict',
			secure: env.NODE_ENV === 'production',
			maxAge: 60 * 60 * 24 * 7 // one week
		});

		throw redirect(307, '/bounce');
	}
};
