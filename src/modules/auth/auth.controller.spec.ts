import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { UsersService } from '../users/users.service';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';

describe('AuthController', () => {
  let controller: AuthController;
  const mockAuthService = {
    getCurrentUser: jest.fn(),
  } as jest.Mocked<Pick<AuthService, 'getCurrentUser'>>;
  const mockUsersService = {
    updatePreferences: jest.fn(),
  } as jest.Mocked<Pick<UsersService, 'updatePreferences'>>;

  beforeEach(() => {
    controller = new AuthController(
      mockAuthService as unknown as AuthService,
      mockUsersService as unknown as UsersService,
    );
  });

  it('me() returns skipLandingPage value from AuthService', async () => {
    const currentUser: AuthenticatedUser = {
      id: 'user_1',
      email: 'u@example.com',
      roles: [],
      orgRoles: [],
      orgPermissions: [],
      isPlatformAdmin: false,
      organizationId: undefined,
    };
    mockAuthService.getCurrentUser.mockResolvedValueOnce({
      ...currentUser,
      name: 'Test User',
      skipLandingPage: true,
    } as Awaited<ReturnType<AuthService['getCurrentUser']>> & {
      skipLandingPage: boolean;
    });

    const res = await controller.me(currentUser);
    expect(res.skipLandingPage).toBe(true);
    expect(mockAuthService.getCurrentUser).toHaveBeenCalledWith(currentUser);
  });

  it('updatePreferences() updates and returns skipLandingPage', async () => {
    const currentUser: AuthenticatedUser = {
      id: 'user_2',
      email: 'u@example.com',
      roles: [],
      orgRoles: [],
      orgPermissions: [],
      isPlatformAdmin: false,
      organizationId: undefined,
    };
    const updatedUser = {
      id: 'user_2',
      skip_landing_page: true,
    } as Awaited<ReturnType<UsersService['updatePreferences']>>;
    mockUsersService.updatePreferences.mockResolvedValueOnce(updatedUser);

    const dto: UpdatePreferencesDto = { skipLandingPage: true };
    const res = await controller.updatePreferences(dto, currentUser);

    expect(res).toEqual({ skipLandingPage: true });
    expect(mockUsersService.updatePreferences).toHaveBeenCalledWith(
      currentUser.id,
      { skipLandingPage: true },
      currentUser.id,
    );
  });
});
