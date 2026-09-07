import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';

describe('AuthController', () => {
  let controller: AuthController;
  const mockAuthService: Partial<AuthService> = {
    getCurrentUser: jest.fn(),
  };
  const mockUsersService: Partial<UsersService> = {
    updatePreferences: jest.fn(),
  };

  beforeEach(() => {
    controller = new AuthController(
      mockAuthService as AuthService,
      mockUsersService as UsersService,
    );
  });

  it('me() returns skipLandingPage value from AuthService', async () => {
    const currentUser = { id: 'user_1' } as any;
    (mockAuthService.getCurrentUser as jest.Mock).mockResolvedValueOnce({
      id: 'user_1',
      email: 'u@example.com',
      name: 'User',
      organizationId: null,
      orgRoles: [],
      isPlatformAdmin: false,
      skipLandingPage: true,
    });

    const res = await controller.me(currentUser);
    expect(res.skipLandingPage).toBe(true);
    expect(mockAuthService.getCurrentUser).toHaveBeenCalledWith(currentUser);
  });

  it('updatePreferences() updates and returns skipLandingPage', async () => {
    const currentUser = { id: 'user_2' } as any;
    (mockUsersService.updatePreferences as jest.Mock).mockResolvedValueOnce({
      id: 'user_2',
      skip_landing_page: true,
    } as any);

    const res = await controller.updatePreferences(
      { skipLandingPage: true } as any,
      currentUser,
    );

    expect(res).toEqual({ skipLandingPage: true });
    expect(mockUsersService.updatePreferences).toHaveBeenCalledWith(
      currentUser.id,
      { skipLandingPage: true },
      currentUser.id,
    );
  });
});
